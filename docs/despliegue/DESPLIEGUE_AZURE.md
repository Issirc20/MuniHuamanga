# Guía de Integración y Despliegue en Microsoft Azure — MuniHuamanga V2
## Sprint 3: Integración y Despliegue en la Nube (Azure for Students)

> **Entidad:** Municipalidad Provincial de Huamanga (Ayacucho, Perú)  
> **Versión Desplegada:** `v2.0.2` (`acrmunihuamanga2601.azurecr.io/munihuamanga-api:v2.0.2`)  
> **Proveedor Cloud:** Microsoft Azure (Suscripción *Azure for Students*)  
> **Región:** `Canada Central` (`canadacentral`)  
> **Grupo de Recursos:** `rg-munihuamanga`  
> **URL Pública Operativa:** https://app-munihuamanga.salmonhill-80c89bcd.canadacentral.azurecontainerapps.io  
> **Repositorio Git:** https://github.com/Issirc20/MuniHuamanga (`develop/munihuamanga-v2`)

---

## 1. Enlaces Públicos de la Solución Desplegada

| Componente / Interfaz | URL Pública HTTPS | Acceso / Rol |
| :--- | :--- | :--- |
| **Inicio (Landing Institucional)** | https://app-munihuamanga.salmonhill-80c89bcd.canadacentral.azurecontainerapps.io/ | Público |
| **Portal Ciudadano** | https://app-munihuamanga.salmonhill-80c89bcd.canadacentral.azurecontainerapps.io/portal-ciudadano.html | `ROLE_CIUDADANO` |
| **Portal Interno (Backoffice)** | https://app-munihuamanga.salmonhill-80c89bcd.canadacentral.azurecontainerapps.io/portal-interno.html | `ROLE_FUNCIONARIO_LICENCIAS` / `ROLE_ADMIN` |
| **Verificación QR Pública e Inspector** | https://app-munihuamanga.salmonhill-80c89bcd.canadacentral.azurecontainerapps.io/verificar-licencia.html | Público / `ROLE_INSPECTOR` |
| **Documentación OpenAPI / Swagger UI** | https://app-munihuamanga.salmonhill-80c89bcd.canadacentral.azurecontainerapps.io/swagger-ui.html | Público / JWT (`bearerAuth`) |
| **Sonda de Salud (Actuator Health)** | https://app-munihuamanga.salmonhill-80c89bcd.canadacentral.azurecontainerapps.io/actuator/health | Público (`status: UP`) |

---

## 2. Plataforma y Componentes Desplegados

La solución se desplegó bajo una arquitectura **Cloud-Native en contenedores** sobre Microsoft Azure, preservando intacta la arquitectura de **Monolito Modular + Clean Architecture (ADR-01)**:

| Recurso / Servicio | Nombre Real | Configuración / Especificación | Rol en el Despliegue |
| :--- | :--- | :--- | :--- |
| **Grupo de Recursos** | `rg-munihuamanga` | Región `Canada Central` | Agrupación lógica y gobierno del ciclo de vida de recursos. |
| **CI/CD Pipeline** | GitHub Actions | [`.github/workflows/deploy-azure.yml`](../../.github/workflows/deploy-azure.yml) | Compila el `Dockerfile` multi-stage (`linux/amd64`) y publica en ACR en cada `push`. |
| **Azure Container Registry (ACR)** | `acrmunihuamanga2601` | SKU `Basic`, admin habilitado | Registro privado de imágenes Docker (`munihuamanga-api:v2.0.2` y `latest`). |
| **Azure Container Apps Environment** | `env-munihuamanga` | Perfil `Consumption`, `--logs-destination none` | Entorno administrado serverless para la ejecución del contenedor. |
| **Azure Container App** | `app-munihuamanga` | `1.0 vCPU`, `2.0 GiB RAM`, `min=1 / max=2` réplicas, Ingress HTTPS externo → puerto `8081` | Ejecuta el Monolito Modular Spring Boot 3.5.16 / Java 21 + interfaces web estáticas. |
| **Azure Database for PostgreSQL** | `pg-munihuamanga-2601` | Flexible Server v15, `Standard_B1ms` (Burstable), `32 GiB`, BD `muni_licencias_db`, `sslmode=require` | Base de datos relacional ACID administrada con respaldos automáticos (7 días). |

---

## 3. Diagrama de Integración y Despliegue (CI/CD + Microsoft Azure)

```mermaid
graph LR
    subgraph DevCI ["Desarrollo y CI/CD (GitHub)"]
        REPO["Repositorio GitHub<br/>Issirc20/MuniHuamanga<br/>(develop/munihuamanga-v2)"]
        GHA["GitHub Actions<br/>deploy-azure.yml<br/>(Docker Buildx linux/amd64)"]
    end

    subgraph AzureCloud ["Microsoft Azure — rg-munihuamanga (Canada Central)"]
        ACR["Azure Container Registry<br/>acrmunihuamanga2601.azurecr.io<br/>munihuamanga-api:v2.0.2"]
        subgraph ACAEnv ["Azure Container Apps (env-munihuamanga)"]
            APP["Container App: app-munihuamanga<br/>Java 21 LTS + Spring Boot 3.5.16<br/>Monolito Modular + Portales Web<br/>Puerto interno: 8081 | 1 vCPU / 2 GiB"]
        end
        PG[("Azure Database for PostgreSQL 15<br/>pg-munihuamanga-2601<br/>BD: muni_licencias_db<br/>Standard_B1ms | TLS sslmode=require")]
    end

    USERS["Ciudadanos, Funcionarios,<br/>Inspectores y Público QR"]

    REPO -->|"git push"| GHA
    GHA -->|"docker push (ACR Secrets)"| ACR
    ACR -->|"Pull imagen v2.0.2"| APP
    USERS -->|"HTTPS 443 (TLS automático)"| APP
    APP -->|"JDBC TCP 5432 (sslmode=require)"| PG
```

---

## 4. Variables de Entorno de Integración Configuradas

Todas las credenciales se configuran mediante variables de entorno/secretos en Azure Container Apps (nunca hardcodeadas en el repositorio):

| Variable | Propósito | Valor / Formato |
| :--- | :--- | :--- |
| `SPRING_DATASOURCE_URL` | Conexión JDBC TLS a Azure PostgreSQL | `jdbc:postgresql://pg-munihuamanga-2601.postgres.database.azure.com:5432/muni_licencias_db?sslmode=require` |
| `SPRING_DATASOURCE_USERNAME` | Usuario administrador PostgreSQL | `muni_user` |
| `SPRING_DATASOURCE_PASSWORD` | Contraseña de base de datos | `<CONFIGURADO_EN_AZURE>` |
| `JWT_SECRET` | Clave de firma HMAC-SHA256 (≥ 256 bits) | `<CLAVE_ALEATORIA_64_CHARS>` |
| `JWT_EXPIRATION_MS` | Vigencia del token de acceso | `1800000` (30 min + cookie de renovación `HttpOnly`) |
| `COOKIE_SEGURA` | Flag `Secure` para cookie `MH_SESION` sobre HTTPS | `true` |
| `MAIL_ENABLED` | Envío SMTP desacoplado | `false` (en entorno demo sin relay SMTP institucional) |
| `ORIGENES_PERMITIDOS` | Lista blanca CORS del backend | `https://app-munihuamanga.salmonhill-80c89bcd.canadacentral.azurecontainerapps.io` |
| `PORTAL_URL` | URL base institucional | `https://app-munihuamanga.salmonhill-80c89bcd.canadacentral.azurecontainerapps.io` |
| `PORTAL_VERIFICACION_URL` | URL base embebida en códigos QR | `https://app-munihuamanga.salmonhill-80c89bcd.canadacentral.azurecontainerapps.io/verificar-licencia.html?codigo=` |

---

## 5. Procedimiento Reproducible de Despliegue

### 5.1. Registro de proveedores y creación de infraestructura (Azure Portal / Cloud Shell)
```bash
# 1. Registrar namespaces en suscripción Azure for Students
az provider register --namespace Microsoft.ContainerRegistry --wait
az provider register --namespace Microsoft.App --wait
az provider register --namespace Microsoft.OperationalInsights --wait
az provider register --namespace Microsoft.DBforPostgreSQL --wait

# 2. Grupo de recursos y registro privado de contenedores (ACR)
az group create --name rg-munihuamanga --location canadacentral
az acr create -g rg-munihuamanga -n acrmunihuamanga2601 --location canadacentral --sku Basic --admin-enabled true
```

### 5.2. Base de datos administrada PostgreSQL 15
- Creada en `rg-munihuamanga` (`pg-munihuamanga-2601`, SKU `Standard_B1ms`, retención de backup `7` días).
- Regla de red habilitada: *Permitir acceso público desde servicios de Azure* (`0.0.0.0`).
- Base de datos creada: `muni_licencias_db` (`UTF8`).

### 5.3. Compilación y publicación automatizada con GitHub Actions (CI/CD)
Debido a que la suscripción *Azure for Students* restringe `az acr build` (`TasksOperationsNotAllowed`), la construcción de la imagen Docker multi-stage se automatizó mediante [`.github/workflows/deploy-azure.yml`](../../.github/workflows/deploy-azure.yml):
1. Configurar secretos `ACR_USERNAME` y `ACR_PASSWORD` en **GitHub → Settings → Secrets and variables → Actions**.
2. Al hacer `git push` en `develop/munihuamanga-v2`, GitHub Actions compila `./Dockerfile` usando **Docker Buildx** con `platforms: linux/amd64`, `provenance: false` y `sbom: false` (garantizando compatibilidad total de manifests con Azure Container Apps) y publica `acrmunihuamanga2601.azurecr.io/munihuamanga-api:v2.0.2`.

### 5.4. Creación y actualización de Azure Container Apps
```bash
ACR_PASS=$(az acr credential show -n acrmunihuamanga2601 --query "passwords[0].value" -o tsv)

# Crear entorno (sin Azure Monitor para compatibilidad con entornos express)
az containerapp env create -n env-munihuamanga -g rg-munihuamanga --location canadacentral --logs-destination none

# Crear Container App en puerto 8081 conectada a PostgreSQL
az containerapp create \
  -n app-munihuamanga -g rg-munihuamanga --environment env-munihuamanga \
  --image acrmunihuamanga2601.azurecr.io/munihuamanga-api:v2.0.2 \
  --registry-server acrmunihuamanga2601.azurecr.io \
  --registry-username acrmunihuamanga2601 \
  --registry-password "$ACR_PASS" \
  --target-port 8081 --ingress external \
  --cpu 1.0 --memory 2.0Gi --min-replicas 1 --max-replicas 2 \
  --env-vars \
    "SPRING_DATASOURCE_URL=jdbc:postgresql://pg-munihuamanga-2601.postgres.database.azure.com:5432/muni_licencias_db?sslmode=require" \
    "SPRING_DATASOURCE_USERNAME=muni_user" \
    "SPRING_DATASOURCE_PASSWORD=<POSTGRES_PASSWORD>" \
    "JWT_SECRET=<JWT_SECRET>" \
    "JWT_EXPIRATION_MS=1800000" \
    "COOKIE_SEGURA=true" \
    "MAIL_ENABLED=false" \
    "ORIGENES_PERMITIDOS=https://app-munihuamanga.salmonhill-80c89bcd.canadacentral.azurecontainerapps.io" \
    "PORTAL_URL=https://app-munihuamanga.salmonhill-80c89bcd.canadacentral.azurecontainerapps.io" \
    "PORTAL_VERIFICACION_URL=https://app-munihuamanga.salmonhill-80c89bcd.canadacentral.azurecontainerapps.io/verificar-licencia.html?codigo="
```

---

## 6. Retos Técnicos Resueltos Durante el Despliegue

| Incidencia Encontrada | Causa Raíz | Solución Aplicada |
| :--- | :--- | :--- |
| `backupRetentionDays is not provided` en Portal Azure | Bug del formulario web ARM al configurar `Burstable B1ms` | Re-ingresar manualmente `7` días en *Configurar servidor → Copias de seguridad*. |
| `RequestDisallowedByAzure` en `westus2` | Política regional de suscripciones *Azure for Students* | Consolidación de todos los recursos en **`canadacentral`**. |
| `Azure Monitor Log Destination is not supported` | Restricción de entornos *express* de Container Apps | Creación del entorno con `--logs-destination none`. |
| `TasksOperationsNotAllowed` en `az acr build` | Restricción de *ACR Tasks* en cuentas estudiantiles | Implementación de CI/CD en **GitHub Actions** (`deploy-azure.yml`) con `docker push`. |
| `BuildFailed: image was not found` pese a existir en ACR | `docker/build-push-action@v6` agrega attestations OCI por defecto | Deshabilitación explícita con `provenance: false`, `sbom: false` y `platforms: linux/amd64`. |
| Bloqueo Paso 1 → Paso 2 en `portal-ciudadano.js` | Frontend consultaba `/api/cuentas/documento/{dni}` (solo funcionarios, `403`) | Resolución del `cuentaId` desde `representaciones` / `GET /api/auth/me` y consulta a `GET /api/cuentas/{id}` (`200 OK`), preservando ADR-02. |
| Error `localhost:8081` al iniciar sesión en `portal-interno.html` en Azure | `portal-interno.js` exigía `window.location.port === '8081'` y en HTTPS (puerto 443) caía al fallback `http://localhost:8081` | Ajuste de `BACKEND_BASE` a ruta relativa para cualquier origen `http`/`https`, manteniendo compatibilidad local y cloud. |

---

## 7. Evidencia de Verificación Post-Despliegue en Vivo

Pruebas ejecutadas directamente contra `https://app-munihuamanga.salmonhill-80c89bcd.canadacentral.azurecontainerapps.io`:

1. **Salud e integración con PostgreSQL (`GET /actuator/health`):**
   - Respuesta `HTTP 200 OK`: `status: "UP"`, componente `db: {"status":"UP", "database":"PostgreSQL"}`.
2. **Lectura de datos sembrados en BD (`GET /api/tupa/tarifas`):**
   - Respuesta `HTTP 200 OK`: **4 tarifas oficiales TUPA** (`BAJO`, `MEDIO`, `ALTO`, `MUY_ALTO`) recuperadas desde `pg-munihuamanga-2601`.
3. **Autenticación JWT y enlace de cuenta (`POST /api/auth/login`):**
   - Respuesta `HTTP 200 OK` para administrado `42567891`: emisión de token Bearer JWT y resolución de `cuentaId=f47ac10b-58cc-4372-a567-0e02b2c3d479`.
4. **Inspección de logs en vivo desde Cloud Shell:**
   ```bash
   az containerapp logs show -n app-munihuamanga -g rg-munihuamanga --type console --tail 60
   ```
