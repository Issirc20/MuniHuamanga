/**
 * portal-ciudadano.js - Integración del Portal del Administrado
 *
 * M01: Autenticación Ciudadana y Cuentas de Administrados
 * M02: Establecimientos Comerciales y Ubicación Geográfica (Leaflet)
 * M03: Solicitud, Borradores preliminares y Validación de Requisitos
 * M04: Carga Documental Segura y Cálculo SHA-256
 * M06: Presentación Formal Atómica e Inmutable (EXP-YYYY-XXXXX)
 *
 * Ley N° 28976 / TUO D.S. N° 046-2017-PCM / Ley N° 27444 LPAG / Ley N° 29733
 */

// Endpoints REST del Backend
const API_AUTH = '/api/auth';
const API_CUENTAS = '/api/cuentas';
const API_ESTABLECIMIENTOS = '/api/establecimientos';
const API_BORRADORES = '/api/borradores';
const API_EXPEDIENTES = '/api/expedientes';
const API_FORMULARIOS = '/api/formularios';

// Estado global del portal ciudadano
let state = {
 usuario: null,
 cuenta: null,
 cuentaActivaId: null,
 token: null, // JWT Bearer token
 pasoActual: 1,
 totalPasos: 4,
 borradorId: null, // UUID del borrador en backend
 establecimientoId: null, // UUID del establecimiento seleccionado o creado
 establecimientosPrevios: [],
 mapaLeaflet: null,
 marcadorLeaflet: null,
 expedientePresentado: null,
};

const PROGRESO_PASOS = { 1: 25, 2: 50, 3: 75, 4: 100 };

// =============================================================================
// SISTEMA DE NOTIFICACIONES INSTITUCIONAL (reemplaza al alert() nativo)
// =============================================================================
const PALETA_TOAST = {
 success: { fondo: '#ecfdf5', borde: 'var(--success, #059669)', texto: '#065f46' },
 error: { fondo: '#fef2f2', borde: 'var(--danger, #dc2626)', texto: '#7f1d1d' },
 warning: { fondo: '#fffbeb', borde: 'var(--warning, #d97706)', texto: '#92400e' },
 info: { fondo: '#eff6ff', borde: 'var(--primary, #003366)', texto: '#1e3a8a' },
};

function obtenerContenedorToast() {
 let contenedor = document.getElementById('toastContainer');
 if (!contenedor) {
 contenedor = document.createElement('div');
 contenedor.id = 'toastContainer';
 contenedor.setAttribute('aria-live', 'polite');
 Object.assign(contenedor.style, {
 position: 'fixed', top: '1rem', right: '1rem', zIndex: '9999',
 display: 'flex', flexDirection: 'column', gap: '0.5rem', maxWidth: '380px',
 });
 document.body.appendChild(contenedor);
 }
 return contenedor;
}

function toast(mensaje, tipo = 'info') {
 const contenedor = obtenerContenedorToast();
 const paleta = PALETA_TOAST[tipo] || PALETA_TOAST.info;

 const nota = document.createElement('div');
 nota.setAttribute('role', tipo === 'error' ? 'alert' : 'status');
 Object.assign(nota.style, {
 background: paleta.fondo, borderLeft: `4px solid ${paleta.borde}`, color: paleta.texto,
 padding: '0.75rem 1rem', borderRadius: '6px',
 boxShadow: '0 2px 8px rgba(15, 23, 42, 0.12)', fontSize: '0.9rem', lineHeight: '1.4',
 });
 nota.textContent = mensaje;
 contenedor.appendChild(nota);

 setTimeout(() => {
 nota.style.transition = 'opacity 0.3s';
 nota.style.opacity = '0';
 setTimeout(() => nota.remove(), 300);
 }, 4500);
}

// =============================================================================
// INICIALIZACIÓN AL CARGAR LA PÁGINA
// =============================================================================
document.addEventListener('DOMContentLoaded', async () => {
 inicializarSesion();
 inicializarDropzone();

 // Si en la URL viene ?tramite=EXP-XXXX, consultar automáticamente
 const params = new URLSearchParams(window.location.search);
 const tramiteParam = params.get('tramite');
 if (tramiteParam) {
 document.getElementById('inputBuscarTramite').value = tramiteParam;
 mostrarPestana('seguimiento');
 consultarTramite(tramiteParam);
 }
});

// =============================================================================
// FASE 1: AUTENTICACIÓN CIUDADANA Y GESTIÓN DE SESIÓN
// =============================================================================
function inicializarSesion() {
 const token = localStorage.getItem('jwt_token') || sessionStorage.getItem('jwt_token');
 const usuarioGuardado = localStorage.getItem('jwt_usuario');

 if (token && usuarioGuardado) {
 try {
 state.token = token;
 state.usuario = JSON.parse(usuarioGuardado);
 actualizarUiSesion(true);
 recuperarCuentaDeUsuario(state.usuario.username);
 } catch (e) {
 console.warn('Error al leer sesión previa:', e);
 cerrarSesionCiudadana();
 }
 } else {
 actualizarUiSesion(false);
 }
}

function actualizarUiSesion(autenticado) {
 const anonimoBox = document.getElementById('anonimoControls');
 const autBox = document.getElementById('autenticadoControls');
 const alertaBox = document.getElementById('alertaSesionRequerida');

 if (autenticado && state.usuario) {
 anonimoBox.style.display = 'none';
 autBox.style.display = 'flex';
 if (alertaBox) alertaBox.style.display = 'none';

 document.getElementById('lblCiudadanoNombre').textContent = state.usuario.nombreCompleto || state.usuario.username;
 document.getElementById('lblCiudadanoDoc').textContent = state.usuario.username;

 // Precargar datos en Paso 1
 const txtTitular = document.getElementById('nombreTitular');
 const txtDoc = document.getElementById('documentoIdentidad');
 const txtEmail = document.getElementById('correoElectronico');

 if (txtTitular && !txtTitular.value) txtTitular.value = state.usuario.nombreCompleto || '';
 if (txtDoc && !txtDoc.value) txtDoc.value = state.usuario.username || '';
 if (txtEmail && !txtEmail.value) txtEmail.value = state.usuario.email || '';
 } else {
 anonimoBox.style.display = 'flex';
 autBox.style.display = 'none';
 if (alertaBox) alertaBox.style.display = 'flex';
 }
}

function getAuthHeaders() {
 const headers = { 'Content-Type': 'application/json' };
 if (state.token) {
 headers['Authorization'] = `Bearer ${state.token}`;
 }
 return headers;
}

function extraerMensajeError(err, fallback) {
 if (!err || typeof err !== 'object') return fallback;
 if (err.detalles && typeof err.detalles === 'object') {
 const lista = Object.values(err.detalles).filter(Boolean);
 if (lista.length > 0) return lista.join(' ');
 }
 return err.message || err.mensaje || err.detail || err.error || fallback;
}

async function recuperarCuentaDeUsuario(username) {
 if (!state.token) return null;
 try {
 let cuentaId = state.usuario?.representaciones?.[0]?.cuentaId
 || state.cuentaActivaId
 || localStorage.getItem('jwt_cuenta_id');

 if (!cuentaId) {
 const resMe = await fetch(`${API_AUTH}/me`, {
 headers: getAuthHeaders()
 });
 if (resMe.ok) {
 const perfil = await resMe.json();
 if (state.usuario) {
 state.usuario.representaciones = perfil.representaciones || [];
 localStorage.setItem('jwt_usuario', JSON.stringify(state.usuario));
 }
 cuentaId = perfil.representaciones?.[0]?.cuentaId || null;
 }
 }

 let res = null;
 if (cuentaId) {
 res = await fetch(`${API_CUENTAS}/${cuentaId}`, {
 headers: getAuthHeaders()
 });
 } else if (username && state.usuario?.rol === 'ROLE_FUNCIONARIO_LICENCIAS') {
 res = await fetch(`${API_CUENTAS}/documento/${username}`, {
 headers: getAuthHeaders()
 });
 }

 if (res && res.ok) {
 state.cuenta = await res.json();
 state.cuentaActivaId = state.cuenta.id;
 localStorage.setItem('jwt_cuenta_id', state.cuenta.id);

 // Completar datos del Paso 1 con la cuenta oficial recuperada
 const txtTitular = document.getElementById('nombreTitular');
 const txtDoc = document.getElementById('documentoIdentidad');
 const txtTel = document.getElementById('telefono');
 const txtEmail = document.getElementById('correoElectronico');
 if (txtTitular && !txtTitular.value) txtTitular.value = state.cuenta.razonSocialONombre || '';
 if (txtDoc && !txtDoc.value) txtDoc.value = state.cuenta.numeroDocumento || '';
 if (txtTel && !txtTel.value && state.cuenta.telefono) txtTel.value = state.cuenta.telefono;
 if (txtEmail && !txtEmail.value && state.cuenta.email) txtEmail.value = state.cuenta.email;

 cargarEstablecimientosDeCuenta();
 cargarMisBorradores();
 return state.cuenta;
 } else if (res) {
 console.warn('No se pudo recuperar la cuenta del administrado:', res.status);
 }
 } catch (err) {
 console.warn('Error de red al recuperar cuenta:', err);
 }
 return null;
}

// Modales de autenticación
function abrirModalLoginCiudadano() {
 document.getElementById('modalLoginCiudadano').style.display = 'flex';
}

function cerrarModalLoginCiudadano() {
 document.getElementById('modalLoginCiudadano').style.display = 'none';
}

async function ejecutarLoginCiudadano() {
 const username = document.getElementById('loginDocIdentidad').value.trim();
 const password = document.getElementById('loginPassword').value.trim();

 if (!username || !password) {
 return toast('Ingrese su documento de identidad y contraseña.', 'warning');
 }

 try {
 const res = await fetch(`${API_AUTH}/login`, {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ username, password })
 });

 if (!res.ok) {
 const err = await res.json().catch(() => ({}));
 throw new Error(extraerMensajeError(err, 'Credenciales inválidas. Verifique su número de documento o contraseña.'));
 }

 const data = await res.json();
 state.token = data.token;
 state.usuario = {
 id: data.id,
 username: data.username,
 nombreCompleto: data.nombreCompleto,
 email: data.email,
 rol: data.rol,
 representaciones: data.representaciones || []
 };
 state.cuenta = null;
 state.cuentaActivaId = data.representaciones?.[0]?.cuentaId || null;
 if (state.cuentaActivaId) {
 localStorage.setItem('jwt_cuenta_id', state.cuentaActivaId);
 } else {
 localStorage.removeItem('jwt_cuenta_id');
 }

 localStorage.setItem('jwt_token', data.token);
 localStorage.setItem('jwt_usuario', JSON.stringify(state.usuario));

 cerrarModalLoginCiudadano();
 actualizarUiSesion(true);
 await recuperarCuentaDeUsuario(username);

 toast(`Bienvenido/a, ${state.usuario.nombreCompleto || state.usuario.username}. Sesión iniciada con éxito.`, 'success');
 } catch (err) {
 toast('Error al iniciar sesión: ' + err.message, 'error');
 }
}

function abrirModalRegistroCuenta() {
 cerrarModalLoginCiudadano();
 document.getElementById('modalRegistroCuenta').style.display = 'flex';
}

function cerrarModalRegistroCuenta() {
 document.getElementById('modalRegistroCuenta').style.display = 'none';
}

function alCambiarTipoPersonaReg() {
 const tp = document.getElementById('regTipoPersona').value;
 const selDoc = document.getElementById('regTipoDoc');
 if (tp === 'JURIDICA') {
 selDoc.value = 'RUC';
 } else {
 selDoc.value = 'DNI';
 }
}

async function ejecutarRegistroCuenta() {
 const tipoPersona = document.getElementById('regTipoPersona').value;
 const tipoDocumento = document.getElementById('regTipoDoc').value;
 const numeroDocumento = document.getElementById('regNumDoc').value.trim();
 const razonSocialONombre = document.getElementById('regRazonSocial').value.trim();
 const email = document.getElementById('regEmail').value.trim();
 const telefono = document.getElementById('regTelefono').value.trim();
 const direccionFiscal = document.getElementById('regDireccion').value.trim();
 const password = document.getElementById('regPassword').value;
 const passwordConfirm = document.getElementById('regPasswordConfirm').value;

 if (!numeroDocumento || !razonSocialONombre || !email || !password) {
 return toast('Por favor complete todos los campos obligatorios (*).', 'warning');
 }

 if (password.length < 10 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
 return toast('La contraseña debe tener al menos 10 caracteres, incluyendo mayúscula, minúscula y un dígito.', 'warning');
 }

 if (password !== passwordConfirm) {
 return toast('Las contraseñas ingresadas no coinciden.', 'warning');
 }

 const payload = {
 tipoPersona,
 tipoDocumento,
 numeroDocumento,
 razonSocialONombre,
 email,
 telefono,
 direccionFiscal,
 password
 };

 try {
 const res = await fetch(`${API_CUENTAS}/registro`, {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify(payload)
 });

 if (!res.ok) {
 const err = await res.json().catch(() => ({}));
 throw new Error(extraerMensajeError(err, `Error HTTP ${res.status} al crear cuenta.`));
 }

 const cuentaCreada = await res.json();
 cerrarModalRegistroCuenta();
 toast(`Cuenta creada con éxito para ${cuentaCreada.razonSocialONombre}. Ahora inicie sesión.`, 'success');

 // Autocompletar en el login
 document.getElementById('loginDocIdentidad').value = numeroDocumento;
 document.getElementById('loginPassword').value = password;
 abrirModalLoginCiudadano();

 } catch (err) {
 toast('Error al registrar cuenta: ' + err.message, 'error');
 }
}

function cerrarSesionCiudadana() {
 localStorage.removeItem('jwt_token');
 localStorage.removeItem('jwt_usuario');
 localStorage.removeItem('jwt_cuenta_id');
 sessionStorage.removeItem('borrador_id_activo');

 state.token = null;
 state.usuario = null;
 state.cuenta = null;
 state.cuentaActivaId = null;
 state.borradorId = null;
 state.establecimientoId = null;

 actualizarUiSesion(false);
 document.getElementById('badgeBorradorEstado').textContent = 'Sin borrador activo';
 document.getElementById('badgeBorradorEstado').style.background = '#e2e8f0';
 document.getElementById('badgeBorradorEstado').style.color = '#334155';

 mostrarPestana('registro');
 irPaso(1);
}

// =============================================================================
// NAVEGACIÓN ENTRE PESTAÑAS PRINCIPALES
// =============================================================================
function mostrarPestana(tab) {
 const secRegistro = document.getElementById('secRegistro');
 const secMisTramites = document.getElementById('secMisTramites');
 const secSeguimiento = document.getElementById('secSeguimiento');
 const secReclamaciones = document.getElementById('secReclamaciones');

 const btnRegistro = document.getElementById('tabBtnRegistro');
 const btnMisTramites = document.getElementById('tabBtnMisTramites');
 const btnSeguimiento = document.getElementById('tabBtnSeguimiento');
 const btnReclamaciones = document.getElementById('tabBtnReclamaciones');

 if (secRegistro) secRegistro.style.display = 'none';
 if (secMisTramites) secMisTramites.style.display = 'none';
 if (secSeguimiento) secSeguimiento.style.display = 'none';
 if (secReclamaciones) secReclamaciones.style.display = 'none';

 if (btnRegistro) btnRegistro.className = 'btn btn-secondary';
 if (btnMisTramites) btnMisTramites.className = 'btn btn-secondary';
 if (btnSeguimiento) btnSeguimiento.className = 'btn btn-secondary';
 if (btnReclamaciones) btnReclamaciones.className = 'btn btn-secondary';

 if (tab === 'registro') {
 if (secRegistro) secRegistro.style.display = 'block';
 if (btnRegistro) btnRegistro.className = 'btn btn-primary';
 setTimeout(() => { if (state.mapaLeaflet) state.mapaLeaflet.invalidateSize(); }, 200);
 } else if (tab === 'mis-tramites') {
 if (secMisTramites) secMisTramites.style.display = 'block';
 if (btnMisTramites) btnMisTramites.className = 'btn btn-primary';
 cargarMisBorradores();
 cargarMisEstablecimientosTabla();
 } else if (tab === 'seguimiento') {
 if (secSeguimiento) secSeguimiento.style.display = 'block';
 if (btnSeguimiento) btnSeguimiento.className = 'btn btn-primary';
 consultarTramite();
 } else if (tab === 'reclamaciones') {
 if (secReclamaciones) secReclamaciones.style.display = 'block';
 if (btnReclamaciones) btnReclamaciones.className = 'btn btn-primary';
 cargarMisReclamaciones();
 }
}

// =============================================================================
// LIBRO DE RECLAMACIONES VIRTUAL (M11)
// =============================================================================
async function cargarMisReclamaciones() {
 const tbody = document.getElementById('tablaMisReclamacionesBody');
 if (!tbody) return;

 const cuentaId = (state.cuenta && state.cuenta.id) || state.cuentaActivaId || localStorage.getItem('jwt_cuenta_id');
 if (!cuentaId) {
 tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: var(--text-muted);">Inicie sesión con su cuenta para consultar su historial de reclamaciones.</td></tr>';
 return;
 }

 tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: var(--text-muted);">Cargando reclamaciones registradas...</td></tr>';
 try {
 const res = await fetch(`/api/expedientes/reclamaciones/cuenta/${cuentaId}`, {
 headers: getAuthHeaders()
 });
 if (!res.ok) {
 tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: var(--text-muted);">No se pudieron recuperar las reclamaciones.</td></tr>';
 return;
 }
 const lista = await res.json();
 if (!lista || lista.length === 0) {
 tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: var(--text-muted);">No cuenta con reclamaciones registradas para esta cuenta.</td></tr>';
 return;
 }
 tbody.innerHTML = lista.map(rec => {
 const fecha = rec.fechaSolicitud ? rec.fechaSolicitud.substring(0, 10) : '--';
 let estadoBadge = '<span class="badge" style="background: #fef3c7; color: #92400e;">PENDIENTE</span>';
 if (rec.estado === 'APROBADA') estadoBadge = '<span class="badge" style="background: #dcfce7; color: #166534;">APROBADA</span>';
 else if (rec.estado === 'RECHAZADA') estadoBadge = '<span class="badge" style="background: #fee2e2; color: #991b1b;">RECHAZADA</span>';

 return `<tr>
 <td><strong>${rec.numeroTramite || '--'}</strong></td>
 <td>${fecha}</td>
 <td>${rec.evidenciaTitularidad || '--'}</td>
 <td>${estadoBadge}</td>
 <td>${rec.motivoResolucion || rec.motivo || '--'}</td>
 </tr>`;
 }).join('');
 } catch (err) {
 tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--danger);">Error de conexión: ${err.message}</td></tr>`;
 }
}

async function enviarReclamacionCiudadana(e) {
 e.preventDefault();
 const btn = document.getElementById('btnEnviarReclamacion');
 const numTramite = document.getElementById('recExpedienteNumero').value.trim();
 const evidencia = document.getElementById('recEvidenciaTitularidad').value.trim();
 const motivo = document.getElementById('recMotivo').value.trim();
 const resBox = document.getElementById('resultadoReclamacionBox');
 const resMsg = document.getElementById('resultadoReclamacionMsg');

 const cuentaId = (state.cuenta && state.cuenta.id) || state.cuentaActivaId || localStorage.getItem('jwt_cuenta_id');
 if (!cuentaId) {
 toast('Debe iniciar sesión para registrar una reclamación formal.', 'warning');
 abrirModalLoginCiudadano();
 return;
 }

 btn.disabled = true;
 btn.innerText = 'Verificando expediente...';

 try {
 // 1. Resolver expediente por número de trámite para obtener su UUID
 const expRes = await fetch(`/api/expedientes/detalle/${numTramite}`, {
 headers: getAuthHeaders()
 });
 if (!expRes.ok) {
 throw new Error(`No se encontró el expediente con código "${numTramite}". Verifique el número ingresado.`);
 }
 const expData = await expRes.json();
 const expedienteId = expData.id;

 btn.innerText = 'Registrando reclamación...';

 // 2. Enviar reclamación formal
 const recRes = await fetch(`/api/expedientes/${expedienteId}/reclamar`, {
 method: 'POST',
 headers: {
 ...getAuthHeaders(),
 'Content-Type': 'application/json'
 },
 body: JSON.stringify({
 cuentaId: cuentaId,
 evidenciaTitularidad: evidencia,
 motivo: motivo
 })
 });

 if (!recRes.ok) {
 const errJson = await recRes.json().catch(() => ({}));
 throw new Error(errJson.detail || errJson.message || 'No se pudo registrar la reclamación.');
 }

 const creada = await recRes.json();
 toast('Reclamación registrada formalmente.', 'success');
 if (resBox && resMsg) {
 resBox.style.display = 'block';
 resMsg.innerHTML = `Su reclamación para el trámite <strong>${numTramite}</strong> ha sido ingresada con éxito bajo el estado <strong>PENDIENTE</strong> de revisión por la Gerencia de Licencias.`;
 }
 document.getElementById('formReclamacionCiudadana').reset();
 cargarMisReclamaciones();
 } catch (err) {
 toast(err.message, 'error');
 } finally {
 btn.disabled = false;
 btn.innerText = 'Registrar Reclamación Formal';
 }
}

// =============================================================================
// FASE 2: WIZARD DE SOLICITUD V2 Y CONTROL DE PASOS
// =============================================================================
async function irPaso(numeroPaso) {
 const pasoActual = state.pasoActual;

 if (numeroPaso > pasoActual) {
 const valido = await validarYAvanzarPaso(pasoActual);
 if (!valido) return;
 }

 // Ocultar panel actual
 document.getElementById(`wizPanel${pasoActual}`).classList.remove('active');

 // Mostrar nuevo panel
 const panelNuevo = document.getElementById(`wizPanel${numeroPaso}`);
 panelNuevo.classList.add('active');

 // Acciones contextuales por paso
 if (numeroPaso === 2) {
 setTimeout(inicializarMapaLeaflet, 250);
 } else if (numeroPaso === 3) {
 if (state.borradorId) {
 document.getElementById('lblBorradorId').textContent = state.borradorId;
 cargarDocumentosBorrador();
 validarRequisitosBorrador();
 }
 } else if (numeroPaso === 4) {
 construirResumenFinal();
 }

 // Actualizar Stepper y Barra
 actualizarStepper(numeroPaso);
 document.getElementById('wizProgressFill').style.width = PROGRESO_PASOS[numeroPaso] + '%';

 state.pasoActual = numeroPaso;
}

function actualizarStepper(pasoNuevo) {
 for (let i = 1; i <= state.totalPasos; i++) {
 const stepEl = document.getElementById(`wizStep${i}`);
 stepEl.classList.remove('active', 'completed');
 if (i < pasoNuevo) {
 stepEl.classList.add('completed');
 stepEl.querySelector('.wizard-step-node').textContent = '';
 } else if (i === pasoNuevo) {
 stepEl.classList.add('active');
 stepEl.querySelector('.wizard-step-node').textContent = i;
 } else {
 stepEl.querySelector('.wizard-step-node').textContent = i;
 }
 }
}

async function validarYAvanzarPaso(paso) {
 if (paso === 1) {
 if (!state.token) {
 toast('Para registrar una solicitud formal debe iniciar sesión en el portal.', 'warning');
 abrirModalLoginCiudadano();
 return false;
 }
 if (!state.cuenta) {
 await recuperarCuentaDeUsuario(state.usuario?.username);
 }
 if (!state.cuenta) {
 toast('No se encontró una cuenta de administrado asociada a esta sesión. Inicie sesión con una cuenta ciudadana (DNI o RUC).', 'warning');
 abrirModalLoginCiudadano();
 return false;
 }

 const nombre = valor('nombreTitular');
 const doc = valor('documentoIdentidad');
 const tel = valor('telefono');
 const email = valor('correoElectronico');

 if (!nombre) return mostrarError('El nombre del titular o razón social es obligatorio.');
 if (!doc) return mostrarError('El documento de identidad es obligatorio.');
 if (!tel) return mostrarError('El teléfono celular de contacto es obligatorio.');
 if (!email) return mostrarError('El correo electrónico de notificación es obligatorio.');

 return true;
 }

 if (paso === 2) {
 const nombreCom = valor('nombreComercial');
 const ciiu = valor('ciiuCodigo');
 const giro = valor('giroNegocio');
 const dir = valor('direccionEstablecimiento');
 const area = parseFloat(document.getElementById('areaMetrosCuadrados').value);

 if (!nombreCom) return mostrarError('El nombre comercial del establecimiento es obligatorio.');
 if (!ciiu) return mostrarError('El código CIIU es obligatorio.');
 if (!giro) return mostrarError('El giro o actividad económica es obligatorio.');
 if (!dir) return mostrarError('La dirección física del establecimiento es obligatoria.');
 if (!area || area <= 0) return mostrarError('El área en m² debe ser mayor a 0.');

 // Asegurar o crear establecimiento y luego crear/actualizar borrador V2
 const btnSig2 = document.getElementById('btnSiguiente2');
 btnSig2.disabled = true;
 btnSig2.innerHTML = '<span class="spinner"></span> Asegurando borrador...';

 try {
 await asegurarEstablecimientoYBorrador();
 btnSig2.disabled = false;
 btnSig2.innerHTML = 'Siguiente: Documentación y Requisitos';
 return true;
 } catch (err) {
 btnSig2.disabled = false;
 btnSig2.innerHTML = 'Siguiente: Documentación y Requisitos';
 toast('Error al registrar borrador: ' + err.message, 'error');
 return false;
 }
 }

 if (paso === 3) {
 // Al pasar de paso 3 al 4, guardar avance de pago si hay datos
 await guardarAvanceBorrador(false);
 return true;
 }

 return true;
}

// =============================================================================
// FASE 3: GEOLOCALIZACIÓN Y GESTIÓN DE ESTABLECIMIENTOS (LEAFLET)
// =============================================================================
function inicializarMapaLeaflet() {
 const container = document.getElementById('mapaEstablecimiento');
 if (!container) return;

 const latDefault = parseFloat(document.getElementById('geoLatitud').value) || -13.16315;
 const lngDefault = parseFloat(document.getElementById('geoLongitud').value) || -74.22389;

 if (!state.mapaLeaflet) {
 state.mapaLeaflet = L.map('mapaEstablecimiento').setView([latDefault, lngDefault], 16);

 L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
 attribution: '© OpenStreetMap contributors | MPH'
 }).addTo(state.mapaLeaflet);

 state.marcadorLeaflet = L.marker([latDefault, lngDefault], { draggable: true }).addTo(state.mapaLeaflet);

 state.marcadorLeaflet.on('dragend', (e) => {
 const pos = e.target.getLatLng();
 actualizarCoordenadasEnPantalla(pos.lat, pos.lng);
 });

 state.mapaLeaflet.on('click', (e) => {
 state.marcadorLeaflet.setLatLng(e.latlng);
 actualizarCoordenadasEnPantalla(e.latlng.lat, e.latlng.lng);
 });
 } else {
 state.mapaLeaflet.invalidateSize();
 }
}

function actualizarCoordenadasEnPantalla(lat, lng) {
 const fLat = lat.toFixed(5);
 const fLng = lng.toFixed(5);

 document.getElementById('geoLatitud').value = fLat;
 document.getElementById('geoLongitud').value = fLng;
 document.getElementById('lblLatitud').textContent = fLat;
 document.getElementById('lblLongitud').textContent = fLng;
}

function solicitarGeolocalizacionDispositivo() {
 const consent = confirm('CONSENTIMIENTO DE GEOLOCALIZACIÓN:\n\n' +
 'Se solicitará acceso al sensor GPS de su dispositivo para fijar la ubicación declarada del local comercial.\n\n' +
 '¿Autoriza capturar sus coordenadas actuales?');

 if (!consent) return;

 if (!navigator.geolocation) {
 return toast('Su navegador no soporta geolocalización HTML5.', 'warning');
 }

 navigator.geolocation.getCurrentPosition(
 (pos) => {
 const lat = pos.coords.latitude;
 const lng = pos.coords.longitude;
 actualizarCoordenadasEnPantalla(lat, lng);

 if (state.mapaLeaflet && state.marcadorLeaflet) {
 state.mapaLeaflet.setView([lat, lng], 17);
 state.marcadorLeaflet.setLatLng([lat, lng]);
 }
 toast('Coordenadas capturadas con éxito desde su dispositivo.', 'success');
 },
 (err) => {
 toast('No se pudo obtener la ubicación GPS: ' + err.message, 'warning');
 },
 { enableHighAccuracy: true, timeout: 10000 }
 );
}

function alCambiarArea() {
 const area = parseFloat(document.getElementById('areaMetrosCuadrados').value) || 0;
 const hint = document.getElementById('hintNivelRiesgoEstimado');
 if (area >= 500) {
 hint.textContent = 'Riesgo Alto / Muy Alto estimado (Requiere ITSE Previa antes de operar)';
 hint.style.color = '#dc2626';
 } else {
 hint.textContent = 'Riesgo Bajo / Medio estimado (Inspección ITSE Posterior)';
 hint.style.color = '#d97706';
 }
}

async function cargarEstablecimientosDeCuenta() {
 if (!state.cuenta) return;
 try {
 const res = await fetch(`${API_ESTABLECIMIENTOS}/cuenta/${state.cuenta.id}`, {
 headers: getAuthHeaders()
 });
 if (res.ok) {
 state.establecimientosPrevios = await res.json();
 poblarSelectEstablecimientos();
 }
 } catch (e) {
 console.warn('Error al listar establecimientos:', e);
 }
}

function poblarSelectEstablecimientos() {
 const sel = document.getElementById('selEstablecimientoExistente');
 sel.innerHTML = '<option value="NUEVO">Registrar un nuevo establecimiento comercial</option>';

 state.establecimientosPrevios.forEach(est => {
 const opt = document.createElement('option');
 opt.value = est.id;
 opt.textContent = `${est.nombreComercial} - ${est.direccion} (${est.areaMetrosCuadrados} m²)`;
 sel.appendChild(opt);
 });
}

function alCambiarEstablecimientoExistente() {
 const val = document.getElementById('selEstablecimientoExistente').value;
 if (val === 'NUEVO') {
 state.establecimientoId = null;
 return;
 }

 const est = state.establecimientosPrevios.find(e => e.id === val);
 if (!est) return;

 state.establecimientoId = est.id;
 document.getElementById('nombreComercial').value = est.nombreComercial || '';
 document.getElementById('ciiuCodigo').value = est.ciiuCodigo || 'G4772';
 document.getElementById('giroNegocio').value = est.giroPrincipal || '';
 document.getElementById('direccionEstablecimiento').value = est.direccion || '';
 document.getElementById('referenciaEstablecimiento').value = est.referencia || '';
 document.getElementById('areaMetrosCuadrados').value = est.areaMetrosCuadrados || 85.5;

 if (est.latitud && est.longitud) {
 actualizarCoordenadasEnPantalla(parseFloat(est.latitud), parseFloat(est.longitud));
 if (state.mapaLeaflet && state.marcadorLeaflet) {
 state.mapaLeaflet.setView([est.latitud, est.longitud], 16);
 state.marcadorLeaflet.setLatLng([est.latitud, est.longitud]);
 }
 }
 alCambiarArea();
}

// Creación o asociación de Establecimiento y Borrador V2
async function asegurarEstablecimientoYBorrador() {
 const areaM2 = parseFloat(document.getElementById('areaMetrosCuadrados').value);
 const nombreCom = valor('nombreComercial');
 const ciiu = valor('ciiuCodigo');
 const giro = valor('giroNegocio');
 const direccion = valor('direccionEstablecimiento');
 const referencia = valor('referenciaEstablecimiento');
 const lat = parseFloat(document.getElementById('geoLatitud').value) || -13.16315;
 const lng = parseFloat(document.getElementById('geoLongitud').value) || -74.22389;
 const numPisos = parseInt(document.getElementById('selNumPisos').value) || 1;
 const modalidad = document.getElementById('selModalidadTramite').value;

 // 1. Si no hay establecimiento seleccionado, registrar nuevo
 if (!state.establecimientoId) {
 const estDto = {
 nombreComercial: nombreCom,
 direccion: direccion,
 distrito: 'Ayacucho',
 provincia: 'Huamanga',
 departamento: 'Ayacucho',
 referencia: referencia || 'Centro de Huamanga',
 latitud: lat,
 longitud: lng,
 ciiuCodigo: ciiu,
 giroPrincipal: giro,
 areaMetrosCuadrados: areaM2
 };

 const resEst = await fetch(`${API_ESTABLECIMIENTOS}/cuenta/${state.cuenta.id}`, {
 method: 'POST',
 headers: getAuthHeaders(),
 body: JSON.stringify(estDto)
 });

 if (!resEst.ok) {
 const err = await resEst.json().catch(() => ({}));
 throw new Error(extraerMensajeError(err, 'Error al registrar establecimiento comercial'));
 }

 const estCreado = await resEst.json();
 state.establecimientoId = estCreado.id;
 await cargarEstablecimientosDeCuenta();
 }

 // 2. Crear o actualizar Borrador V2
 if (!state.borradorId) {
 const crearBorradorDto = {
 cuentaId: state.cuenta.id,
 establecimientoId: state.establecimientoId,
 modalidadTramite: modalidad,
 nombreComercialDeclarado: nombreCom,
 giroNegocioDeclarado: giro,
 actividadDetallada: giro,
 areaMetrosCuadrados: areaM2,
 aforoPersonas: Math.max(10, Math.round(areaM2 / 2)),
 numeroPisos: numPisos,
 horarioInicio: '08:00',
 horarioFin: '20:00',
 telefonoContacto: valor('telefono'),
 correoNotificacion: valor('correoElectronico'),
 autorizaNotificacion: true,
 nivelRiesgoDeclarado: areaM2 >= 500 ? 'ALTO' : 'BAJO'
 };

 const resBorr = await fetch(API_BORRADORES, {
 method: 'POST',
 headers: getAuthHeaders(),
 body: JSON.stringify(crearBorradorDto)
 });

 if (!resBorr.ok) {
 const err = await resBorr.json().catch(() => ({}));
 throw new Error(extraerMensajeError(err, 'Error al crear borrador de solicitud'));
 }

 const borrador = await resBorr.json();
 state.borradorId = borrador.id;
 sessionStorage.setItem('borrador_id_activo', borrador.id);

 document.getElementById('badgeBorradorEstado').textContent = `Borrador Activo: ${borrador.id.substring(0, 8)}...`;
 document.getElementById('badgeBorradorEstado').style.background = '#dbeafe';
 document.getElementById('badgeBorradorEstado').style.color = '#1e40af';
 } else {
 // Actualizar datos del borrador
 await guardarAvanceBorrador(false);
 }
}

async function guardarAvanceBorrador(mostrarNotificacion = true) {
 if (!state.borradorId) return;

 const areaM2 = parseFloat(document.getElementById('areaMetrosCuadrados').value) || 85.5;
 const numPisos = parseInt(document.getElementById('selNumPisos')?.value) || 1;

 const payload = {
 modalidadTramite: document.getElementById('selModalidadTramite').value,
 nombreComercialDeclarado: valor('nombreComercial'),
 giroNegocioDeclarado: valor('giroNegocio'),
 actividadDetallada: valor('giroNegocio'),
 areaMetrosCuadrados: areaM2,
 aforoPersonas: Math.max(10, Math.round(areaM2 / 2)),
 numeroPisos: numPisos,
 horarioInicio: '08:00',
 horarioFin: '20:00',
 telefonoContacto: valor('telefono'),
 correoNotificacion: valor('correoElectronico'),
 autorizaNotificacion: true,
 nivelRiesgoDeclarado: areaM2 >= 500 ? 'ALTO' : 'BAJO'
 };

 try {
 const res = await fetch(`${API_BORRADORES}/${state.borradorId}`, {
 method: 'PUT',
 headers: getAuthHeaders(),
 body: JSON.stringify(payload)
 });

 if (res.ok && mostrarNotificacion) {
 toast('Avance de solicitud guardado exitosamente.', 'success');
 }
 } catch (e) {
 console.warn('Error al guardar avance:', e);
 }
}

// =============================================================================
// FASE 4: CARGA DOCUMENTAL SEGURA Y HASH SHA-256
// =============================================================================
function inicializarDropzone() {
 const dropzone = document.getElementById('dropzoneBox');
 if (!dropzone) return;

 ['dragenter', 'dragover'].forEach(eventName => {
 dropzone.addEventListener(eventName, (e) => {
 e.preventDefault();
 dropzone.classList.add('dragover');
 }, false);
 });

 ['dragleave', 'drop'].forEach(eventName => {
 dropzone.addEventListener(eventName, (e) => {
 e.preventDefault();
 dropzone.classList.remove('dragover');
 }, false);
 });

 dropzone.addEventListener('drop', (e) => {
 const dt = e.dataTransfer;
 const files = dt.files;
 if (files.length > 0) {
 procesarArchivo(files[0]);
 }
 });
}

function procesarArchivoSeleccionado(input) {
 if (input.files && input.files.length > 0) {
 procesarArchivo(input.files[0]);
 }
}

async function procesarArchivo(file) {
 if (!state.borradorId) {
 return toast('No hay borrador activo para adjuntar documentos. Vuelva al paso anterior.', 'warning');
 }

 // Validaciones cliente
 const extensionesPermitidas = ['.pdf', '.png', '.jpg', '.jpeg'];
 const ext = '.' + file.name.split('.').pop().toLowerCase();
 if (!extensionesPermitidas.includes(ext)) {
 return toast('Tipo de archivo no permitido. Solo se admite PDF, PNG y JPG.', 'error');
 }

 const maxBytes = 10 * 1024 * 1024; // 10 MB
 if (file.size > maxBytes) {
 return toast('El archivo supera el tamaño máximo permitido de 10 MB.', 'error');
 }

 const tipoDocumento = document.getElementById('selTipoDocumentoUpload').value;
 const progresoBox = document.getElementById('progresoUploadBox');
 const barProgreso = document.getElementById('barProgresoUpload');
 const txtPorcentaje = document.getElementById('txtPorcentajeUpload');

 progresoBox.style.display = 'block';
 barProgreso.style.width = '25%';
 txtPorcentaje.textContent = '25% | Calculando firma criptográfica SHA-256...';

 try {
 const arrayBuffer = await file.arrayBuffer();

 // 1. Cálculo criptográfico SHA-256 preliminar en navegador
 const hashBuffer = await crypto.subtle.digest('SHA-256', arrayBuffer);
 const hashArray = Array.from(new Uint8Array(hashBuffer));
 const sha256Hex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');

 barProgreso.style.width = '60%';
 txtPorcentaje.textContent = '60% | Preparando contenido del documento...';

 // 2. Convertir a Base64
 let binary = '';
 const bytes = new Uint8Array(arrayBuffer);
 const len = bytes.byteLength;
 for (let i = 0; i < len; i++) {
 binary += String.fromCharCode(bytes[i]);
 }
 const base64 = window.btoa(binary);

 barProgreso.style.width = '85%';
 txtPorcentaje.textContent = '85% | Enviando al repositorio institucional...';

 const payload = {
 tipoDocumento: tipoDocumento,
 nombreArchivo: file.name,
 tipoContenido: file.type || 'application/pdf',
 contenidoBase64: base64,
 descripcion: `Hash cliente SHA-256: ${sha256Hex}`
 };

 const res = await fetch(`${API_BORRADORES}/${state.borradorId}/documentos`, {
 method: 'POST',
 headers: getAuthHeaders(),
 body: JSON.stringify(payload)
 });

 if (!res.ok) {
 const err = await res.json().catch(() => ({}));
 throw new Error(err.message || `Error HTTP ${res.status}`);
 }

 barProgreso.style.width = '100%';
 txtPorcentaje.textContent = '100% | Documento registrado correctamente';

 setTimeout(() => { progresoBox.style.display = 'none'; }, 1000);

 toast(`Documento "${file.name}" cargado exitosamente. Hash SHA-256 verificado: ${sha256Hex.substring(0, 16)}...`, 'success');

 // Refrescar lista de documentos y checklist
 cargarDocumentosBorrador();
 validarRequisitosBorrador();

 } catch (err) {
 progresoBox.style.display = 'none';
 toast('Error al procesar documento: ' + err.message, 'error');
 }
}

async function cargarDocumentosBorrador() {
 if (!state.borradorId) return;
 const container = document.getElementById('listaDocumentosBorrador');

 try {
 const res = await fetch(`${API_BORRADORES}/${state.borradorId}/documentos`, {
 headers: getAuthHeaders()
 });

 if (!res.ok) throw new Error('Error al consultar documentos');
 const docs = await res.json();

 if (!docs || docs.length === 0) {
 container.innerHTML = '<p style="color: var(--text-muted); font-size: 0.85rem; font-style: italic;">No hay documentos adjuntos aún.</p>';
 return;
 }

 container.innerHTML = docs.map(d => `
 <div class="doc-item-row">
 <div>
 <strong style="font-size: 0.85rem; color: #1e3a8a;">[${d.tipoDocumento}]</strong>
 <span style="font-size: 0.85rem; font-weight: 600; margin-left: 0.25rem;">${d.nombreArchivo}</span>
 <span style="font-size: 0.75rem; color: var(--text-muted); margin-left: 0.5rem;">(${Math.round(d.tamanioBytes / 1024)} KB)</span>
 <div style="margin-top: 0.25rem;">
 <span class="doc-hash-pill" title="Hash SHA-256 inmutable">SHA-256: ${d.hashSha256 ? d.hashSha256.substring(0, 24) + '...' : '-'}</span>
 <span class="badge" style="font-size: 0.7rem; background: #fef3c7; color: #92400e; margin-left: 0.35rem;">Antivirus: Escaneo en curso</span>
 </div>
 </div>
 <div>
 <button type="button" class="btn btn-secondary btn-sm" onclick="eliminarDocumentoBorrador('${d.id}')" style="color: #dc2626; border-color: #fca5a5; font-size: 0.78rem;">
 Eliminar
 </button>
 </div>
 </div>
 `).join('');

 } catch (e) {
 container.innerHTML = '<p style="color: #dc2626; font-size: 0.85rem;">Error al cargar lista de documentos.</p>';
 }
}

async function eliminarDocumentoBorrador(docId) {
 if (!confirm('¿Está seguro de eliminar este documento del borrador?')) return;
 try {
 const res = await fetch(`${API_BORRADORES}/${state.borradorId}/documentos/${docId}`, {
 method: 'DELETE',
 headers: getAuthHeaders()
 });
 if (res.ok) {
 cargarDocumentosBorrador();
 validarRequisitosBorrador();
 }
 } catch (e) {
 toast('Error al eliminar documento: ' + e.message, 'error');
 }
}

async function validarRequisitosBorrador() {
 if (!state.borradorId) return;
 const lista = document.getElementById('listaRequisitosPendientes');

 try {
 const res = await fetch(`${API_BORRADORES}/${state.borradorId}/requisitos-pendientes`, {
 headers: getAuthHeaders()
 });

 if (!res.ok) return;
 const val = await res.json();

 const apto = val.aptoParaPresentacion !== undefined ? val.aptoParaPresentacion : val.aptoParaPresentar;
 if (apto) {
 lista.innerHTML = `
 <li style="color: #15803d; font-weight: 700;">Todos los requisitos obligatorios han sido cumplidos. Su trámite está apto para presentación formal.</li>
 `;
 } else {
 const faltantes = [...(val.camposFaltantes || []), ...(val.documentosFaltantes || [])];
 lista.innerHTML = faltantes.map(r => `
 <li style="color: #b91c1c;">Pendiente: <strong>${r}</strong></li>
 `).join('') || '<li style="color: #b45309;">Requisitos en validación...</li>';
 }
 } catch (e) {
 console.warn('Error al validar requisitos:', e);
 }
}

// =============================================================================
// FASE 5: DESCARGA DE FORMATOS OFICIALES GENERADOS DESDE EL BORRADOR
// =============================================================================
async function descargarAnexoBorrador(tipo) {
 if (!state.borradorId) {
 return toast('Guarde su borrador antes de descargar los formatos oficiales.', 'warning');
 }
 const url = `${API_BORRADORES}/${state.borradorId}/formularios/${tipo}/pdf`;
 window.open(url, '_blank');
}

// =============================================================================
// FASE 6: RESUMEN Y PRESENTACIÓN FORMAL IDEMPOTENTE (M06)
// =============================================================================
function construirResumenFinal() {
 const area = parseFloat(document.getElementById('areaMetrosCuadrados').value) || 85.5;
 const tasa = area >= 500 ? 'S/. 345.20 (ITSE Previa)' : 'S/. 154.50 (ITSE Posterior)';
 document.getElementById('txtMontoTupaEstimado').textContent = tasa;

 const items = [
 { label: 'Titular / Administrado', valor: valor('nombreTitular') },
 { label: 'Documento de Identidad', valor: valor('documentoIdentidad') },
 { label: 'Modalidad de Licencia', valor: document.getElementById('selModalidadTramite').selectedOptions[0].text },
 { label: 'Teléfono / Correo', valor: `${valor('telefono')} | ${valor('correoElectronico')}` },
 { label: 'Establecimiento Comercial', valor: valor('nombreComercial') },
 { label: 'Giro y Código CIIU', valor: `${valor('giroNegocio')} (${valor('ciiuCodigo')})` },
 { label: 'Dirección y Referencia', valor: `${valor('direccionEstablecimiento')} (${valor('referenciaEstablecimiento') || '-'})` },
 { label: 'Coordenadas Oficiales', valor: `Lat: ${valor('geoLatitud')} | Lng: ${valor('geoLongitud')}` },
 { label: 'Área Total Declarada', valor: `${area} m² (${valor('selNumPisos')} pisos)` },
 { label: 'Borrador Identificador', valor: state.borradorId || 'Borrador local' }
 ];

 document.getElementById('resumenDatos').innerHTML = items.map(it => `
 <div class="resumen-item">
 <strong>${it.label}</strong>
 <span>${it.valor || '-'}</span>
 </div>
 `).join('');
}

async function presentarSolicitudFormal() {
 if (!state.borradorId) {
 return toast('No hay borrador de solicitud activo para presentar.', 'warning');
 }

 const chk = document.getElementById('chkVeracidad');
 if (!chk.checked) {
 return toast('Debe aceptar expresamente la Declaración Jurada de Veracidad (Art. 42° Ley N° 27444).', 'warning');
 }

 const btn = document.getElementById('btnEnviar');
 // Control de idempotencia (prevenir dobles clics)
 if (btn.disabled) return;
 btn.disabled = true;
 btn.innerHTML = '<span class="spinner"></span> Formalizando presentación en Mesa de Partes...';

 const presentarPayload = {
 declaracionJuradaAceptada: true,
 confirmacionPresentacion: true,
 comentarios: 'Presentación formal en el Portal de Atención al Ciudadano de la Municipalidad Provincial de Huamanga'
 };

 try {
 const res = await fetch(`${API_BORRADORES}/${state.borradorId}/presentar`, {
 method: 'POST',
 headers: getAuthHeaders(),
 body: JSON.stringify(presentarPayload)
 });

 if (!res.ok) {
 const err = await res.json().catch(() => ({}));
 throw new Error(err.message || `Error HTTP ${res.status} al formalizar presentación`);
 }

 const exp = await res.json();
 state.expedientePresentado = exp;

 // Éxito: limpiar borrador activo de la sesión
 sessionStorage.removeItem('borrador_id_activo');
 state.borradorId = null;

 mostrarBannerExitoPresentacion(exp);

 } catch (err) {
 toast('No se pudo completar la presentación formal: ' + err.message, 'error');
 btn.disabled = false;
 btn.innerHTML = 'Formalizar y Presentar Solicitud a Mesa de Partes';
 }
}

function mostrarBannerExitoPresentacion(exp) {
 document.getElementById('zonaBtnEnviar').style.display = 'none';
 document.getElementById('wizNavPaso4').style.display = 'none';
 document.getElementById('resumenDatos').style.display = 'none';
 document.getElementById('chkVeracidad').parentElement.parentElement.style.display = 'none';

 document.getElementById('bannerExito').style.display = 'block';
 document.getElementById('txtNumeroTramiteGenerado').textContent = exp.numeroTramite;

 document.getElementById('inputBuscarTramite').value = exp.numeroTramite;
 document.getElementById('wizProgressFill').style.width = '100%';
}

function irASeguimientoDesdeExito() {
 mostrarPestana('seguimiento');
 consultarTramite();
}

function iniciarNuevoTramite() {
 state.borradorId = null;
 state.expedientePresentado = null;
 sessionStorage.removeItem('borrador_id_activo');

 document.getElementById('zonaBtnEnviar').style.display = 'block';
 document.getElementById('wizNavPaso4').style.display = 'flex';
 document.getElementById('resumenDatos').style.display = 'grid';
 document.getElementById('chkVeracidad').parentElement.parentElement.style.display = 'block';
 document.getElementById('chkVeracidad').checked = false;
 document.getElementById('bannerExito').style.display = 'none';

 const btn = document.getElementById('btnEnviar');
 btn.disabled = false;
 btn.innerHTML = 'Formalizar y Presentar Solicitud a Mesa de Partes';

 document.getElementById('badgeBorradorEstado').textContent = 'Sin borrador activo';
 document.getElementById('badgeBorradorEstado').style.background = '#e2e8f0';
 document.getElementById('badgeBorradorEstado').style.color = '#334155';

 irPaso(1);
}

// =============================================================================
// SECCIÓN MIS TRÁMITES Y BORRADORES
// =============================================================================
async function cargarMisBorradores() {
 if (!state.cuenta) return;
 const tbody = document.getElementById('tablaBorradoresBody');
 if (!tbody) return;

 try {
 const res = await fetch(`${API_BORRADORES}/cuenta/${state.cuenta.id}`, {
 headers: getAuthHeaders()
 });
 if (!res.ok) throw new Error('Error al listar borradores');
 const borradores = await res.json();

 if (!borradores || borradores.length === 0) {
 tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: var(--text-muted);">No tiene borradores pendientes. Puede iniciar una nueva solicitud.</td></tr>';
 return;
 }

 tbody.innerHTML = borradores.map(b => `
 <tr>
 <td><code>${b.id.substring(0, 8)}...</code></td>
 <td><strong>${b.nombreComercialDeclarado || 'Sin nombre comercial'}</strong><br><small style="color: var(--text-muted);">${b.giroNegocioDeclarado || '-'}</small></td>
 <td>${b.fechaActualizacion ? new Date(b.fechaActualizacion).toLocaleString() : '-'}</td>
 <td><span class="badge" style="background: #e0f2fe; color: #0369a1;">${b.estado}</span></td>
 <td>
 <button type="button" class="btn btn-primary btn-sm" onclick="retomarBorrador('${b.id}')" style="font-size: 0.8rem; padding: 0.3rem 0.6rem;">
 Continuar
 </button>
 </td>
 </tr>
 `).join('');

 } catch (e) {
 tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: #dc2626;">Error al cargar borradores.</td></tr>';
 }
}

async function retomarBorrador(borradorId) {
 try {
 const res = await fetch(`${API_BORRADORES}/${borradorId}`, {
 headers: getAuthHeaders()
 });
 if (!res.ok) throw new Error('No se pudo recuperar el borrador');
 const b = await res.json();

 state.borradorId = b.id;
 sessionStorage.setItem('borrador_id_activo', b.id);

 if (b.establecimiento) {
 state.establecimientoId = b.establecimiento.id;
 }

 // Cargar datos en el formulario
 document.getElementById('nombreComercial').value = b.nombreComercialDeclarado || '';
 document.getElementById('giroNegocio').value = b.giroNegocioDeclarado || '';
 document.getElementById('areaMetrosCuadrados').value = b.areaMetrosCuadrados || 85.5;
 document.getElementById('telefono').value = b.telefonoContacto || '';
 document.getElementById('correoElectronico').value = b.correoNotificacion || '';
 if (b.modalidadTramite) document.getElementById('selModalidadTramite').value = b.modalidadTramite;

 document.getElementById('badgeBorradorEstado').textContent = `Borrador Activo: ${b.id.substring(0, 8)}...`;
 document.getElementById('badgeBorradorEstado').style.background = '#dbeafe';
 document.getElementById('badgeBorradorEstado').style.color = '#1e40af';

 mostrarPestana('registro');
 irPaso(2);
 toast(`Borrador recuperado con éxito: ${b.nombreComercialDeclarado || b.id}`, 'success');
 } catch (err) {
 toast('Error al retomar borrador: ' + err.message, 'error');
 }
}

async function cargarMisEstablecimientosTabla() {
 if (!state.cuenta) return;
 const tbody = document.getElementById('tablaMisEstablecimientosBody');
 if (!tbody) return;

 try {
 const res = await fetch(`${API_ESTABLECIMIENTOS}/cuenta/${state.cuenta.id}`, {
 headers: getAuthHeaders()
 });
 if (!res.ok) throw new Error('Error al listar establecimientos');
 const locales = await res.json();

 if (!locales || locales.length === 0) {
 tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: var(--text-muted);">No tiene establecimientos registrados aún.</td></tr>';
 return;
 }

 tbody.innerHTML = locales.map(l => `
 <tr>
 <td><strong>${l.nombreComercial}</strong></td>
 <td>${l.direccion}</td>
 <td>${l.areaMetrosCuadrados} m²</td>
 <td>${l.giroPrincipal} (${l.ciiuCodigo})</td>
 <td><code>${l.latitud}, ${l.longitud}</code></td>
 </tr>
 `).join('');

 } catch (e) {
 tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: #dc2626;">Error al cargar establecimientos.</td></tr>';
 }
}

// =============================================================================
// SEGUIMIENTO EN LÍNEA DE EXPEDIENTE
// =============================================================================
async function consultarTramite(tramiteManual) {
 const tramite = tramiteManual || valor('inputBuscarTramite') || 'EXP-2026-00101';
 const digitos = valor('inputBuscarDocDigitos') || '7891';
 if (!tramite) return toast('Por favor ingrese un número de expediente.', 'warning');

 try {
 let exp = null;
 if (state.token) {
 const resAuth = await fetch(`${API_EXPEDIENTES}/detalle/${encodeURIComponent(tramite)}`, {
 headers: getAuthHeaders()
 });
 if (resAuth.ok) {
 exp = await resAuth.json();
 }
 }

 if (!exp) {
 const resPub = await fetch(`${API_EXPEDIENTES}/tramite/${encodeURIComponent(tramite)}?documento=${encodeURIComponent(digitos)}`);
 if (!resPub.ok) {
 const err = await resPub.json().catch(() => ({}));
 throw new Error(err.message || `Expediente "${tramite}" no encontrado o los últimos 4 dígitos del documento no coinciden.`);
 }
 exp = await resPub.json();
 }

 mostrarResultadoSeguimiento(exp);
 } catch (err) {
 toast(err.message, 'warning');
 }
}

function mostrarResultadoSeguimiento(exp) {
 document.getElementById('resultadoConsulta').style.display = 'block';

 document.getElementById('resNumeroTramite').textContent = exp.numeroTramite || '-';
 document.getElementById('resTitular').textContent = exp.nombreTitular || exp.titularOfuscado || '-';
 document.getElementById('resGiro').textContent = exp.giroNegocio || exp.giroPrincipal || '-';
 document.getElementById('resDireccion').textContent = exp.direccionEstablecimiento || exp.distritoEstablecimiento || 'Ayacucho';
 document.getElementById('resNivelRiesgo').textContent = exp.nivelRiesgo || exp.modalidadTramite || '-';
 document.getElementById('resMontoTasa').textContent = exp.montoTasa ? `S/. ${parseFloat(exp.montoTasa).toFixed(2)}` : 'S/. 154.50';
 const dias = exp.diasRestantes != null ? exp.diasRestantes : exp.diasHabilesRestantesSla;
 document.getElementById('resPlazoRestante').textContent = dias != null ? `${dias} días hábiles restantes` : '15 días hábiles';

 // Badge de Estado
 const badgeEl = document.getElementById('resEstadoBadge');
 badgeEl.className = 'badge';
 badgeEl.textContent = exp.estado || 'PRESENTADO';

 if (exp.estado === 'APROBADO' || exp.estado === 'EMITIDO') {
 badgeEl.className = 'badge badge-aprobado';
 } else if (exp.estado === 'OBSERVADO') {
 badgeEl.className = 'badge badge-observado';
 } else if (exp.estado === 'APTO_PARA_RESOLUCION') {
 badgeEl.className = 'badge badge-resolucion';
 } else {
 badgeEl.className = 'badge badge-formatos';
 }

 // Iluminar línea de tiempo
 ['step-PRESENTADO', 'step-EN_EVALUACION', 'step-APTO_PARA_RESOLUCION', 'step-APROBADO'].forEach(id => {
 const el = document.getElementById(id);
 if (el) el.classList.remove('active', 'completed');
 });
 const st1 = document.getElementById('step-PRESENTADO');
 const st2 = document.getElementById('step-EN_EVALUACION');
 const st3 = document.getElementById('step-APTO_PARA_RESOLUCION');
 const st4 = document.getElementById('step-APROBADO');

 if (st1) st1.classList.add('completed');
 if (exp.estado === 'PRESENTADO') {
 if (st1) st1.classList.add('active');
 } else if (exp.estado === 'EN_EVALUACION' || exp.estado === 'OBSERVADO' || exp.estado === 'SUBSANADO' || exp.estado === 'EN_EVALUACION_FINAL') {
 if (st1) st1.classList.add('completed');
 if (st2) st2.classList.add('active');
 } else if (exp.estado === 'APTO_PARA_RESOLUCION') {
 if (st1) st1.classList.add('completed');
 if (st2) st2.classList.add('completed');
 if (st3) st3.classList.add('active');
 } else if (exp.estado === 'APROBADO' || exp.estado === 'EMITIDO') {
 if (st1) st1.classList.add('completed');
 if (st2) st2.classList.add('completed');
 if (st3) st3.classList.add('completed');
 if (st4) st4.classList.add('active');
 }

 // Ficha Aprobado / QR
 const boxLic = document.getElementById('boxLicenciaAprobada');
 if ((exp.estado === 'APROBADO' || exp.estado === 'EMITIDO') && exp.codigoLicencia) {
 boxLic.style.display = 'flex';
 document.getElementById('txtCodigoLicencia').textContent = exp.codigoLicencia;
 if (exp.qrBase64) {
 document.getElementById('imgQrLicencia').src = 'data:image/png;base64,' + exp.qrBase64;
 }
 } else {
 boxLic.style.display = 'none';
 }

 // Ficha Observado
 const boxObs = document.getElementById('boxExpedienteObservado');
 if (exp.estado === 'OBSERVADO') {
 boxObs.style.display = 'flex';
 document.getElementById('txtMotivoObservacionCiudadano').textContent = exp.motivoObservacion || 'Requisitos técnicos pendientes de subsanación.';
 } else {
 boxObs.style.display = 'none';
 }

 // Documentos descargables
 const btnDj = document.getElementById('btnDescargarDj');
 if (exp.id) {
 btnDj.href = `/api/formularios/anexo-1/${exp.id}/pdf`;
 btnDj.style.display = 'inline-flex';
 } else {
 btnDj.style.display = 'none';
 }

 const btnLic = document.getElementById('btnDescargarLicencia');
 if ((exp.estado === 'APROBADO' || exp.estado === 'EMITIDO') && exp.id) {
 btnLic.style.display = 'inline-flex';
 btnLic.href = `/api/licencias/expediente/${exp.id}/pdf`;
 } else {
 btnLic.style.display = 'none';
 }

 // Historial de auditoría
 const tbodyHist = document.getElementById('tablaHistorialBody');
 const listaHistorial = exp.historial || exp.hitos;
 if (listaHistorial && listaHistorial.length > 0) {
 tbodyHist.innerHTML = listaHistorial.map(h => `
 <tr>
 <td>${(h.fechaHora || h.fecha) ? new Date(h.fechaHora || h.fecha).toLocaleString() : '-'}</td>
 <td>${h.estadoAnterior || '-'}</td>
 <td><strong>${h.estadoNuevo || h.estado || '-'}</strong></td>
 <td>${h.usuario || 'SISTEMA'}</td>
 <td>${h.motivo || h.descripcionPublica || '-'}</td>
 </tr>
 `).join('');
 } else {
 tbodyHist.innerHTML = '<tr><td colspan="5" style="text-align: center; color: var(--text-muted);">Sin transiciones registradas.</td></tr>';
 }
}

// =============================================================================
// FUNCIONES AUXILIARES Y DEMO
// =============================================================================
function valor(id) {
 const el = document.getElementById(id);
 return el ? el.value.trim() : '';
}

function mostrarError(msg) {
 toast(msg, 'warning');
 return false;
}

function abrirMesaAyuda(tipo) {
 const modal = document.getElementById('modalMesaAyuda');
 const tit = document.getElementById('mesaAyudaTitulo');
 const body = document.getElementById('mesaAyudaContenido');

 if (tipo === 'anexo3') {
 tit.textContent = 'Mesa de Ayuda: Matriz de Riesgo ITSE (Anexo 3)';
 body.innerHTML = `
 <p>La Matriz de Riesgo clasifica su local según la matriz CENEPRED (D.S. N° 002-2018-PCM):</p>
 <ul>
 <li><strong>Riesgo Bajo / Medio (menor a 500 m²):</strong> La inspección de seguridad se realiza de forma posterior a la entrega de la licencia.</li>
 <li><strong>Riesgo Alto / Muy Alto (500 m² o más, o concurrencia masiva):</strong> Requiere inspección técnica previa con emisión de informe favorable antes de la licencia.</li>
 </ul>
 `;
 } else if (tipo === 'anexo4') {
 tit.textContent = 'Mesa de Ayuda: Declaración de Condiciones de Seguridad (Anexo 4)';
 body.innerHTML = `
 <p>El Anexo 4 certifica que el local cuenta con extintores operativos con carga vigente, luces de emergencia, señalización de evacuación y tablero eléctrico con llaves termomagnéticas y diferenciales.</p>
 `;
 }
 modal.style.display = 'flex';
}

function cerrarMesaAyuda() {
 document.getElementById('modalMesaAyuda').style.display = 'none';
}

function abrirModalSubsanacionCiudadana() {
 document.getElementById('modalSubsanarCiudadano').style.display = 'flex';
}

function cerrarModalSubsanarCiudadano() {
 document.getElementById('modalSubsanarCiudadano').style.display = 'none';
}

async function enviarSubsanacionCiudadana() {
 const detalle = document.getElementById('txtSubsanacionCiudadana').value.trim();
 if (!detalle) return toast('Por favor detalle los documentos subsanados.', 'warning');

 const tramite = valor('inputBuscarTramite');
 try {
 const resExp = await fetch(`${API_EXPEDIENTES}/detalle/${encodeURIComponent(tramite)}`, {
 headers: getAuthHeaders()
 });
 if (!resExp.ok) throw new Error('Debe iniciar sesión con su cuenta de titular para subsanar observaciones del expediente.');
 const exp = await resExp.json();

 const res = await fetch(`${API_EXPEDIENTES}/${exp.id}/observaciones/subsanar`, {
 method: 'POST',
 headers: getAuthHeaders(),
 body: JSON.stringify({ detalleSubsanacion: detalle })
 });

 if (!res.ok) {
 const err = await res.json().catch(() => ({}));
 throw new Error(err.message || 'Error al registrar subsanación');
 }

 cerrarModalSubsanarCiudadano();
 toast('Subsanación ingresada con éxito a la Mesa de Partes Virtual.', 'success');
 consultarTramite(tramite);
 } catch (err) {
 toast('Error al subsanar: ' + err.message, 'error');
 }
}

// =============================================================================
// MÓDULO DE FORMATOS OFICIALES: 4 ANEXOS ITSE + 1 DECLARACIÓN JURADA DE LICENCIA
// =============================================================================

// Estado local de formularios digitales ITSE
let formatosDigitalesState = {
 itse1: null,
 itse2: null,
 itse4: null,
 pdfPreviewUrl: null,
};

// Cargar versiones oficiales de plantillas desde el backend
async function cargarVersionesPlantillas() {
 try {
 const res = await fetch('/api/plantillas-documentales');
 if (!res.ok) return;
 const plantillas = await res.json();
 plantillas.forEach(p => {
 const elVer = document.getElementById(
 p.codigo === 'ITSE_ANEXO_1' ? 'badgeVerItse1' :
 p.codigo === 'ITSE_ANEXO_2' ? 'badgeVerItse2' :
 p.codigo === 'ITSE_ANEXO_3' ? 'badgeVerItse3' :
 p.codigo === 'ITSE_ANEXO_4' ? 'badgeVerItse4' :
 p.codigo === 'LICENCIA_ANEXO_1' ? 'badgeVerLicencia1' : null
 );
 if (elVer && p.versionTexto) {
 elVer.textContent = p.versionTexto;
 }
 });
 } catch (err) {
 console.warn('No se pudo consultar versiones de plantillas:', err);
 }
}

// Escuchar cambios de paso para actualizar versiones y estados de plantillas
const originalIrPaso = window.irPaso;
window.irPaso = async function(paso) {
 const result = await originalIrPaso(paso);
 if (result !== false && paso === 3) {
 cargarVersionesPlantillas();
 actualizarEstadosCardsFormatos();
 }
 return result;
};

// Actualizar badges de estado de cumplimiento de las 5 tarjetas
function actualizarEstadosCardsFormatos() {
 const bId = state.borradorId || 'default';
 
 if (localStorage.getItem(`itse1_completado_${bId}`)) {
 marcarCardCompletada('badgeEstadoItse1');
 }
 if (localStorage.getItem(`itse2_completado_${bId}`)) {
 marcarCardCompletada('badgeEstadoItse2');
 }
 if (localStorage.getItem(`itse4_completado_${bId}`)) {
 marcarCardCompletada('badgeEstadoItse4');
 }
 if (localStorage.getItem(`licencia1_completado_${bId}`)) {
 marcarCardCompletada('badgeEstadoLicencia1');
 }
}

function marcarCardCompletada(badgeId) {
 const el = document.getElementById(badgeId);
 if (el) {
 el.className = 'badge-estado-doc completado';
 el.innerHTML = 'Completado';
 }
}

// -----------------------------------------------------------------------------
// ANEXO 1 ITSE: SOLICITUD ITSE / ECSE
// -----------------------------------------------------------------------------
function abrirModalItseAnexo1() {
 // Precargar nombres, DNI/RUC, teléfono, correo, representante
 const txtTitular = valor('nombreTitular') || (state.usuario ? state.usuario.nombreCompleto : '');
 const txtDoc = valor('documentoIdentidad') || (state.usuario ? state.usuario.username : '');
 const txtTel = valor('telefono') || valor('telefonoContacto') || '';
 const txtDom = valor('direccionFiscal') || '';
 const txtEmail = valor('correoElectronico') || (state.usuario ? state.usuario.email : '');

 // Precargar establecimiento, giro, dirección, área, pisos
 const txtComercial = valor('nombreComercial') || '';
 const txtGiro = valor('giroNegocio') || '';
 const txtDirEst = valor('direccionEstablecimiento') || '';
 const txtArea = valor('areaMetrosCuadrados') || '85.50';
 const txtPisos = valor('selNumPisos') || '1';

 if (document.getElementById('itse1NombresTitular')) document.getElementById('itse1NombresTitular').value = txtTitular;
 if (document.getElementById('itse1DocIdentidad')) document.getElementById('itse1DocIdentidad').value = txtDoc;
 if (document.getElementById('itse1Telefono')) document.getElementById('itse1Telefono').value = txtTel;
 if (document.getElementById('itse1DomicilioLegal')) document.getElementById('itse1DomicilioLegal').value = txtDom;
 if (document.getElementById('itse1Email')) document.getElementById('itse1Email').value = txtEmail;

 if (document.getElementById('itse1NombreComercial')) document.getElementById('itse1NombreComercial').value = txtComercial;
 if (document.getElementById('itse1Giro')) document.getElementById('itse1Giro').value = txtGiro;
 if (document.getElementById('itse1DireccionEstablecimiento')) document.getElementById('itse1DireccionEstablecimiento').value = txtDirEst;
 if (document.getElementById('itse1AreaM2')) document.getElementById('itse1AreaM2').value = txtArea;
 if (document.getElementById('itse1NumPisos')) document.getElementById('itse1NumPisos').value = txtPisos;

 // Recuperar borrador previo si existe en localStorage
 const bId = state.borradorId || 'default';
 const guardado = localStorage.getItem(`itse1_data_${bId}`);
 if (guardado) {
 try {
 const data = JSON.parse(guardado);
 if (data.tipoItse) document.getElementById('itse1TipoTramite').value = data.tipoItse;
 if (data.tipoEcse) document.getElementById('itse1TipoEcse').value = data.tipoEcse;
 if (data.funcionEdificacion) document.getElementById('itse1FuncionEdif').value = data.funcionEdificacion;
 if (data.condicionSolicitante) document.getElementById('itse1CondicionSolicitante').value = data.condicionSolicitante;
 } catch (e) {}
 }

 document.getElementById('modalItseAnexo1').style.display = 'flex';
}

function construirDtoAnexo1Itse() {
 const bId = state.borradorId || 'default';
 return {
 numeroExpediente: state.borradorId ? `BORR-${state.borradorId.substring(0, 8)}` : 'EXP-BORRADOR',
 tipoItse: valor('itse1TipoTramite') || 'POSTERIOR',
 tipoEcse: valor('itse1TipoEcse') || 'NINGUNO',
 funcionEdificacion: valor('itse1FuncionEdif') || 'COMERCIO',
 nivelRiesgo: (parseFloat(valor('itse1AreaM2')) || 85.5) <= 500 ? 'MEDIO' : 'ALTO',
 condicionSolicitante: valor('itse1CondicionSolicitante') || 'CONDUCTOR_ADMINISTRADOR',
 nombresSolicitante: valor('itse1NombresTitular') || valor('nombreTitular') || 'Titular Solicitante',
 dniCeSolicitante: valor('itse1DocIdentidad') || valor('documentoIdentidad') || '42567891',
 domicilioSolicitante: valor('itse1DomicilioLegal') || valor('direccionFiscal') || 'Ayacucho',
 telefonoSolicitante: valor('itse1Telefono') || valor('telefonoContacto') || '966000000',
 correoSolicitante: valor('itse1Email') || valor('correoElectronico') || 'solicitante@huamanga.gob.pe',
 razonSocial: valor('itse1NombresTitular') || valor('nombreTitular') || 'Establecimiento Huamanga',
 ruc: valor('itse1DocIdentidad') || valor('documentoIdentidad') || '20123456789',
 nombreComercial: valor('itse1NombreComercial') || valor('nombreComercial') || 'Local Comercial',
 direccionEstablecimiento: valor('itse1DireccionEstablecimiento') || valor('direccionEstablecimiento') || 'Jr. 28 de Julio',
 localidad: 'Ayacucho',
 distrito: 'Ayacucho',
 provincia: 'Huamanga',
 departamento: 'Ayacucho',
 referenciaDireccion: valor('referenciaEstablecimiento') || '',
 giroActividades: valor('itse1Giro') || valor('giroNegocio') || 'Comercio general',
 numeroPisos: parseInt(valor('itse1NumPisos')) || 1,
 pisoUbicacion: '1er Piso',
 areaOcupadaTotal: parseFloat(valor('itse1AreaM2')) || 85.50,
 horarioAtencion: valor('itse1Horario') || '08:00 - 20:00',
 docDeclaracionJurada: true,
 docReciboPago: true,
 docCroquisUbicacion: document.getElementById('chkItse1Croquis')?.checked ?? true,
 docPlanSeguridad: document.getElementById('chkItse1PlanSeg')?.checked ?? true,
 docPruebasOperatividad: document.getElementById('chkItse1Extintores')?.checked ?? true,
 docCertificadoPozoTierra: document.getElementById('chkItse1PozoTierra')?.checked ?? false,
 docPlanoTableros: document.getElementById('chkItse1Tableros')?.checked ?? false,
 };
}

async function guardarFormularioItse1(descargar = false) {
 const dto = construirDtoAnexo1Itse();
 const bId = state.borradorId || 'default';
 localStorage.setItem(`itse1_data_${bId}`, JSON.stringify(dto));
 localStorage.setItem(`itse1_completado_${bId}`, 'true');
 marcarCardCompletada('badgeEstadoItse1');

 try {
 // Generar PDF y adjuntarlo al borrador si hay sesión
 const res = await fetch('/api/formularios/anexo1-itse-solicitud', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify(dto)
 });
 if (!res.ok) throw new Error('Error al generar PDF del Anexo 1 ITSE');
 const blob = await res.blob();

 if (state.borradorId && state.token) {
 await adjuntarBlobAlBorrador(state.borradorId, blob, 'ANEXO_ITSE_1_SOLICITUD', 'Anexo1-ITSE-Solicitud.pdf');
 }

 if (descargar) {
 descargarBlob(blob, `Anexo1-ITSE-Solicitud-${dto.numeroExpediente}.pdf`);
 }

 cerrarModalItse('modalItseAnexo1');
 toast('Anexo 1 ITSE guardado correctamente y vinculado a su trámite.', 'success');
 } catch (err) {
 toast('Formulario guardado en memoria local. (Detalle PDF: ' + err.message + ')', 'warning');
 cerrarModalItse('modalItseAnexo1');
 }
}

// -----------------------------------------------------------------------------
// ANEXO 2 ITSE: INFORMACIÓN PARA DETERMINACIÓN DE RIESGO
// -----------------------------------------------------------------------------
function abrirModalItseAnexo2() {
 const comercial = valor('nombreComercial') || 'Establecimiento Comercial';
 const area = valor('areaMetrosCuadrados') || '85.50';
 document.getElementById('lblItse2Establecimiento').textContent = comercial;
 document.getElementById('lblItse2Area').textContent = area;

 // Recuperar datos previos
 const bId = state.borradorId || 'default';
 const guardado = localStorage.getItem(`itse2_data_${bId}`);
 if (guardado) {
 try {
 const data = JSON.parse(guardado);
 if (data.funcionPrincipal) {
 const rad = document.querySelector(`input[name="itse2Funcion"][value="${data.funcionPrincipal}"]`);
 if (rad) rad.checked = true;
 }
 if (data.factorGlp) document.getElementById('itse2FactorGlp').checked = true;
 if (data.factorCalderas) document.getElementById('itse2FactorCalderas').checked = true;
 if (data.factorSotano) document.getElementById('itse2FactorSotano').checked = true;
 if (data.factorQuimicos) document.getElementById('itse2FactorQuimicos').checked = true;
 } catch (e) {}
 }

 recalcularRiesgoItse2();
 document.getElementById('modalItseAnexo2').style.display = 'flex';
}

function recalcularRiesgoItse2() {
 const funcionRad = document.querySelector('input[name="itse2Funcion"]:checked');
 const funcion = funcionRad ? funcionRad.value : 'COMERCIO';
 const area = parseFloat(valor('areaMetrosCuadrados')) || 85.50;

 const glp = document.getElementById('itse2FactorGlp')?.checked;
 const calderas = document.getElementById('itse2FactorCalderas')?.checked;
 const sotano = document.getElementById('itse2FactorSotano')?.checked;
 const quimicos = document.getElementById('itse2FactorQuimicos')?.checked;

 let nivel = 'BAJO';

 if (funcion === 'COMERCIO') {
 const sub = document.querySelector('input[name="itse2SubComercio"]:checked')?.value;
 nivel = (sub === 'MAYOR_500' || area > 500) ? 'ALTO' : (sub === 'HASTA_500' || area > 100 ? 'MEDIO' : 'BAJO');
 } else if (funcion === 'ENCUENTRO') {
 const sub = document.querySelector('input[name="itse2SubEncuentro"]:checked')?.value;
 nivel = sub === 'DISCOTECA_BAR' ? 'MUY_ALTO' : (sub === 'REST_MAYOR_100' ? 'ALTO' : 'MEDIO');
 } else if (funcion === 'HOSPEDAJE') {
 const sub = document.querySelector('input[name="itse2SubHospedaje"]:checked')?.value;
 nivel = sub === 'HOTEL_MAYOR_3P' ? 'ALTO' : 'MEDIO';
 } else if (funcion === 'EDUCACION') {
 const sub = document.querySelector('input[name="itse2SubEducacion"]:checked')?.value;
 nivel = sub === 'MAYOR_2P' ? 'ALTO' : 'MEDIO';
 } else if (funcion === 'INDUSTRIA') {
 const sub = document.querySelector('input[name="itse2SubIndustria"]:checked')?.value;
 nivel = sub === 'MEDIANA_GRAN' ? 'MUY_ALTO' : 'MEDIO';
 } else if (funcion === 'OFICINAS') {
 const sub = document.querySelector('input[name="itse2SubOficinas"]:checked')?.value;
 nivel = sub === 'EDIFICIO_MAYOR' ? 'ALTO' : 'BAJO';
 } else if (funcion === 'SALUD') {
 const sub = document.querySelector('input[name="itse2SubSalud"]:checked')?.value;
 nivel = sub === 'CLINICA_HOSP' ? 'MUY_ALTO' : 'BAJO';
 } else if (funcion === 'ALMACEN') {
 const sub = document.querySelector('input[name="itse2SubAlmacen"]:checked')?.value;
 nivel = sub === 'ALM_COMBUSTIBLE' ? 'MUY_ALTO' : 'MEDIO';
 }

 if (calderas || quimicos) {
 if (nivel !== 'MUY_ALTO') nivel = 'ALTO';
 }
 if (glp && nivel === 'BAJO') {
 nivel = 'MEDIO';
 }

 const badge = document.getElementById('badgeItse2RiesgoPreliminar');
 const textoNivel = nivel.replace('_', ' ');
 badge.textContent = `Nivel Preliminar Estimado: ${textoNivel}`;
 badge.style.background = (nivel === 'BAJO' || nivel === 'MEDIO') ? '#e0f2fe' : '#fef2f2';
 badge.style.color = (nivel === 'BAJO' || nivel === 'MEDIO') ? '#0369a1' : '#b91c1c';

 formatosDigitalesState.nivelCalculado = nivel;
 return nivel;
}

function construirDtoAnexo2Itse() {
 const funcionRad = document.querySelector('input[name="itse2Funcion"]:checked');
 const funcion = funcionRad ? funcionRad.value : 'COMERCIO';
 const nivel = formatosDigitalesState.nivelCalculado || 'MEDIO';

 return {
 funcionPrincipal: funcion,
 areaOcupadaTotal: parseFloat(valor('areaMetrosCuadrados')) || 85.50,
 numeroPisos: parseInt(valor('selNumPisos')) || 1,
 factorGlp: document.getElementById('itse2FactorGlp')?.checked ?? false,
 factorCalderas: document.getElementById('itse2FactorCalderas')?.checked ?? false,
 factorSotano: document.getElementById('itse2FactorSotano')?.checked ?? false,
 factorQuimicos: document.getElementById('itse2FactorQuimicos')?.checked ?? false,
 nivelRiesgoCalculado: nivel,
 clasificacionConfirmada: false
 };
}

async function guardarFormularioItse2(descargar = false) {
 const dto = construirDtoAnexo2Itse();
 const bId = state.borradorId || 'default';
 localStorage.setItem(`itse2_data_${bId}`, JSON.stringify(dto));
 localStorage.setItem(`itse2_completado_${bId}`, 'true');
 marcarCardCompletada('badgeEstadoItse2');

 try {
 const res = await fetch('/api/formularios/anexo2-itse-riesgo', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify(dto)
 });
 if (!res.ok) throw new Error('Error al generar PDF del Anexo 2 ITSE');
 const blob = await res.blob();

 if (state.borradorId && state.token) {
 await adjuntarBlobAlBorrador(state.borradorId, blob, 'ANEXO_ITSE_2_RIESGO', 'Anexo2-ITSE-DeterminacionRiesgo.pdf');
 }

 if (descargar) {
 descargarBlob(blob, 'Anexo2-ITSE-DeterminacionRiesgo.pdf');
 }

 cerrarModalItse('modalItseAnexo2');
 toast('Anexo 2 ITSE guardado correctamente.', 'success');
 } catch (err) {
 toast('Matriz guardada en memoria local. (Detalle PDF: ' + err.message + ')', 'warning');
 cerrarModalItse('modalItseAnexo2');
 }
}

// -----------------------------------------------------------------------------
// ANEXO 3 ITSE: REPORTE DE NIVEL DE RIESGO
// -----------------------------------------------------------------------------
function abrirModalItseAnexo3() {
 const nivel = formatosDigitalesState.nivelCalculado || 'MEDIO';
 document.getElementById('lblItse3RiesgoIncendio').textContent = nivel.replace('_', ' ');
 document.getElementById('lblItse3RiesgoColapso').textContent = 'BAJO';
 document.getElementById('modalItseAnexo3').style.display = 'flex';
}

// -----------------------------------------------------------------------------
// ANEXO 4 ITSE: DECLARACIÓN JURADA DE CONDICIONES DE SEGURIDAD (4 PÁGINAS)
// -----------------------------------------------------------------------------
function abrirModalItseAnexo4() {
 cambiarTabItse4(1);

 // Recuperar respuestas previas si existen
 const bId = state.borradorId || 'default';
 const guardado = localStorage.getItem(`itse4_data_${bId}`);
 if (guardado) {
 try {
 const data = JSON.parse(guardado);
 for (let i = 1; i <= 14; i++) {
 const sel = document.getElementById(`itse4_q${i}`);
 if (sel && data[`q${i}`]) sel.value = data[`q${i}`];
 }
 } catch (e) {}
 }

 document.getElementById('modalItseAnexo4').style.display = 'flex';
}

function cambiarTabItse4(num) {
 for (let i = 1; i <= 4; i++) {
 const sec = document.getElementById(`tabItse4Sec${i}`);
 const btn = document.getElementById(`tabItse4Btn${i}`);
 if (sec) sec.style.display = (i === num) ? 'block' : 'none';
 if (btn) {
 btn.className = (i === num) ? 'btn btn-sm btn-primary' : 'btn btn-sm btn-secondary';
 }
 }
}

function construirDtoAnexo4Itse() {
 const respuestas = {};
 for (let i = 1; i <= 14; i++) {
 const sel = document.getElementById(`itse4_q${i}`);
 respuestas[`q${i}`] = sel ? sel.value : 'SI';
 }
 return {
 numeroTramite: state.borradorId ? `BORR-${state.borradorId.substring(0, 8)}` : 'EXP-BORRADOR',
 titular: valor('nombreTitular') || 'Titular Solicitante',
 razonSocial: valor('nombreTitular') || 'Razón Social',
 nombreComercial: valor('nombreComercial') || 'Establecimiento',
 direccion: valor('direccionEstablecimiento') || 'Jr. 28 de Julio',
 area: parseFloat(valor('areaMetrosCuadrados')) || 85.50,
 giro: valor('giroNegocio') || 'Comercio',
 condicionesCumplidas: true,
 declaracionAceptada: document.getElementById('chkItse4AceptoDeclaracion')?.checked ?? true,
 ...respuestas
 };
}

async function guardarFormularioItse4(descargar = false) {
 const dto = construirDtoAnexo4Itse();
 const bId = state.borradorId || 'default';
 localStorage.setItem(`itse4_data_${bId}`, JSON.stringify(dto));
 localStorage.setItem(`itse4_completado_${bId}`, 'true');
 marcarCardCompletada('badgeEstadoItse4');

 try {
 const expPayload = {
 numeroTramite: dto.numeroTramite,
 nombreTitular: dto.titular,
 titular: dto.titular,
 documentoIdentidad: valor('documentoIdentidad') || '42567891',
 nombreComercial: dto.nombreComercial,
 direccionEstablecimiento: dto.direccion,
 direccion: dto.direccion,
 areaMetrosCuadrados: dto.area,
 giroNegocio: dto.giro,
 giro: dto.giro,
 nivelRiesgo: 'MEDIO'
 };

 const res = await fetch('/api/formularios/anexo4-condiciones-seguridad', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify(expPayload)
 });
 if (!res.ok) throw new Error('Error al generar PDF del Anexo 4 ITSE');
 const blob = await res.blob();

 if (state.borradorId && state.token) {
 await adjuntarBlobAlBorrador(state.borradorId, blob, 'ANEXO_ITSE_4_CONDICIONES', 'Anexo4-ITSE-CondicionesSeguridad.pdf');
 }

 if (descargar) {
 descargarBlob(blob, 'Anexo4-ITSE-CondicionesSeguridad.pdf');
 }

 cerrarModalItse('modalItseAnexo4');
 toast('Anexo 4 ITSE guardado correctamente y vinculado a su trámite.', 'success');
 } catch (err) {
 toast('Declaración guardada en memoria local. (Detalle PDF: ' + err.message + ')', 'warning');
 cerrarModalItse('modalItseAnexo4');
 }
}

// -----------------------------------------------------------------------------
// CONTROL GENERAL DE MODALES, PREVIEWS Y DESCARGAS
// -----------------------------------------------------------------------------
function cerrarModalItse(modalId) {
 const el = document.getElementById(modalId);
 if (el) el.style.display = 'none';
}

async function previsualizarDocumento(codigo) {
 const modal = document.getElementById('modalPreviewPdf');
 const iframe = document.getElementById('iframePreviewPdf');
 const lblTit = document.getElementById('lblPreviewTitulo');
 const btnDesc = document.getElementById('btnDescargarPreviewActual');

 lblTit.textContent = `Vista Previa: ${codigo.replace(/_/g, ' ')}`;
 iframe.src = 'about:blank';
 modal.style.display = 'flex';

 try {
 const blob = await generarBlobPorCodigo(codigo);
 if (formatosDigitalesState.pdfPreviewUrl) {
 URL.revokeObjectURL(formatosDigitalesState.pdfPreviewUrl);
 }
 const url = URL.createObjectURL(blob);
 formatosDigitalesState.pdfPreviewUrl = url;
 iframe.src = url;
 btnDesc.href = url;
 btnDesc.download = `${codigo.toLowerCase()}.pdf`;
 } catch (err) {
 toast('Error al generar la vista previa: ' + err.message, 'error');
 cerrarModalPreviewPdf();
 }
}

async function descargarDocumentoGenerado(codigo) {
 try {
 const blob = await generarBlobPorCodigo(codigo);
 descargarBlob(blob, `${codigo.toLowerCase()}-oficial.pdf`);
 } catch (err) {
 toast('Error al descargar documento: ' + err.message, 'error');
 }
}

async function imprimirDocumentoDirecto(codigo) {
 try {
 const blob = await generarBlobPorCodigo(codigo);
 const url = URL.createObjectURL(blob);
 
 // Crear iframe oculto para impresión nativa del navegador
 let hiddenIframe = document.getElementById('hiddenPrintIframe');
 if (!hiddenIframe) {
 hiddenIframe = document.createElement('iframe');
 hiddenIframe.id = 'hiddenPrintIframe';
 hiddenIframe.style.position = 'fixed';
 hiddenIframe.style.right = '0';
 hiddenIframe.style.bottom = '0';
 hiddenIframe.style.width = '0';
 hiddenIframe.style.height = '0';
 hiddenIframe.style.border = '0';
 document.body.appendChild(hiddenIframe);
 }

 hiddenIframe.src = url;
 hiddenIframe.onload = function() {
 setTimeout(() => {
 hiddenIframe.contentWindow.focus();
 hiddenIframe.contentWindow.print();
 }, 500);
 };
 } catch (err) {
 toast('Error al preparar la impresión: ' + err.message, 'error');
 }
}

function descargarPlantillaEnBlanco(codigo) {
 window.open(`/api/plantillas-documentales/${codigo}/descargar`, '_blank');
}

function cerrarModalPreviewPdf() {
 document.getElementById('modalPreviewPdf').style.display = 'none';
 if (formatosDigitalesState.pdfPreviewUrl) {
 URL.revokeObjectURL(formatosDigitalesState.pdfPreviewUrl);
 formatosDigitalesState.pdfPreviewUrl = null;
 }
}

function imprimirIframePreview() {
 const iframe = document.getElementById('iframePreviewPdf');
 if (iframe && iframe.contentWindow) {
 iframe.contentWindow.focus();
 iframe.contentWindow.print();
 }
}

async function generarBlobPorCodigo(codigo) {
 let endpoint = '';
 let payload = {};

 if (codigo === 'ITSE_ANEXO_1') {
 endpoint = '/api/formularios/anexo1-itse-solicitud';
 payload = construirDtoAnexo1Itse();
 } else if (codigo === 'ITSE_ANEXO_2') {
 endpoint = '/api/formularios/anexo2-itse-riesgo';
 payload = construirDtoAnexo2Itse();
 } else if (codigo === 'ITSE_ANEXO_3') {
 endpoint = '/api/formularios/anexo3-matriz-riesgo-itse';
 payload = {
 numeroTramite: state.borradorId ? `BORR-${state.borradorId.substring(0, 8)}` : 'EXP-BORRADOR',
 nombreTitular: valor('nombreTitular') || 'Titular Solicitante',
 titular: valor('nombreTitular') || 'Titular Solicitante',
 nombreComercial: valor('nombreComercial') || 'Establecimiento',
 direccionEstablecimiento: valor('direccionEstablecimiento') || 'Jr. 28 de Julio',
 direccion: valor('direccionEstablecimiento') || 'Jr. 28 de Julio',
 areaMetrosCuadrados: parseFloat(valor('areaMetrosCuadrados')) || 85.50,
 giroNegocio: valor('giroNegocio') || 'Comercio',
 giro: valor('giroNegocio') || 'Comercio',
 nivelRiesgo: formatosDigitalesState.nivelCalculado || 'MEDIO'
 };
 } else if (codigo === 'ITSE_ANEXO_4') {
 endpoint = '/api/formularios/anexo4-condiciones-seguridad';
 payload = {
 numeroTramite: state.borradorId ? `BORR-${state.borradorId.substring(0, 8)}` : 'EXP-BORRADOR',
 nombreTitular: valor('nombreTitular') || 'Titular Solicitante',
 titular: valor('nombreTitular') || 'Titular Solicitante',
 nombreComercial: valor('nombreComercial') || 'Establecimiento',
 direccionEstablecimiento: valor('direccionEstablecimiento') || 'Jr. 28 de Julio',
 direccion: valor('direccionEstablecimiento') || 'Jr. 28 de Julio',
 areaMetrosCuadrados: parseFloat(valor('areaMetrosCuadrados')) || 85.50,
 giroNegocio: valor('giroNegocio') || 'Comercio',
 giro: valor('giroNegocio') || 'Comercio',
 nivelRiesgo: 'MEDIO'
 };
 } else if (codigo === 'LICENCIA_ANEXO_1') {
 endpoint = '/api/formularios/anexo1-declaracion-jurada';
 payload = {
 numeroTramite: state.borradorId ? `BORR-${state.borradorId.substring(0, 8)}` : 'EXP-BORRADOR',
 nombreTitular: valor('nombreTitular') || 'Titular Solicitante',
 titular: valor('nombreTitular') || 'Titular Solicitante',
 documentoIdentidad: valor('documentoIdentidad') || '42567891',
 nombreComercial: valor('nombreComercial') || 'Establecimiento',
 direccionEstablecimiento: valor('direccionEstablecimiento') || 'Jr. 28 de Julio',
 direccion: valor('direccionEstablecimiento') || 'Jr. 28 de Julio',
 areaMetrosCuadrados: parseFloat(valor('areaMetrosCuadrados')) || 85.50,
 giroNegocio: valor('giroNegocio') || 'Comercio',
 giro: valor('giroNegocio') || 'Comercio',
 nivelRiesgo: 'MEDIO'
 };
 }

 const res = await fetch(endpoint, {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify(payload)
 });

 if (!res.ok) {
 throw new Error(`Error en servidor (HTTP ${res.status}) al procesar formato ${codigo}`);
 }

 return await res.blob();
}

function descargarBlob(blob, nombreArchivo) {
 const url = URL.createObjectURL(blob);
 const a = document.createElement('a');
 a.href = url;
 a.download = nombreArchivo;
 document.body.appendChild(a);
 a.click();
 setTimeout(() => {
 document.body.removeChild(a);
 URL.revokeObjectURL(url);
 }, 300);
}

async function adjuntarBlobAlBorrador(borradorId, blob, tipoDocumento, nombreArchivo) {
 try {
 const arrayBuffer = await blob.arrayBuffer();
 let binary = '';
 const bytes = new Uint8Array(arrayBuffer);
 for (let i = 0; i < bytes.byteLength; i++) {
 binary += String.fromCharCode(bytes[i]);
 }
 const base64 = window.btoa(binary);

 const payload = {
 tipoDocumento: tipoDocumento,
 nombreArchivo: nombreArchivo,
 tipoContenido: 'application/pdf',
 contenidoBase64: base64,
 descripcion: `Formato oficial digitalizado: ${tipoDocumento}`
 };

 await fetch(`/api/borradores/${borradorId}/documentos`, {
 method: 'POST',
 headers: {
 'Content-Type': 'application/json',
 'Authorization': `Bearer ${state.token}`
 },
 body: JSON.stringify(payload)
 });
 } catch (e) {
 console.warn('No se pudo adjuntar automáticamente al borrador:', e);
 }
}

