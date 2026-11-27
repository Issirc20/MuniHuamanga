package pe.gob.munihuamanga.licencias.expedientes.config;

import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Contact;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.info.License;
import io.swagger.v3.oas.models.security.SecurityRequirement;
import io.swagger.v3.oas.models.security.SecurityScheme;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Configuración institucional de OpenAPI 3.0 / Swagger UI para la Municipalidad Provincial de Huamanga.
 */
@Configuration
public class OpenApiConfig {

    private static final String SECURITY_SCHEME_NAME = "bearerAuth";

    @Bean
    public OpenAPI openAPI() {
        return new OpenAPI()
                .info(new Info()
                        .title("MuniHuamanga - API de Gestión Digital de Licencias de Funcionamiento")
                        .description("Catálogo interactivo de servicios REST para la digitalización integral del trámite de "
                                + "licencias de funcionamiento, evaluación de zonificación PDU, inspección ITSE, resoluciones "
                                + "administrativas, libro de reclamaciones y verificación QR oficial - Municipalidad Provincial de Huamanga.")
                        .version("v2.0.0")
                        .contact(new Contact()
                                .name("Subgerencia de Comercio y Licencias / Gerencia de Tecnologías de Información")
                                .email("sistemas@munihuamanga.gob.pe")
                                .url("https://munihuamanga.gob.pe"))
                        .license(new License()
                                .name("Uso Oficial MPH - Ley N° 28976 / Ley N° 27444")
                                .url("https://www.gob.pe/munihuamanga")))
                .addSecurityItem(new SecurityRequirement().addList(SECURITY_SCHEME_NAME))
                .components(new Components()
                        .addSecuritySchemes(SECURITY_SCHEME_NAME, new SecurityScheme()
                                .name(SECURITY_SCHEME_NAME)
                                .type(SecurityScheme.Type.HTTP)
                                .scheme("bearer")
                                .bearerFormat("JWT")
                                .description("Ingrese el token JWT institucional obtenido en /api/auth/login")));
    }
}
