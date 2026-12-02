# Directorio de talleres y repuestos de MotoSys

## Motociclistas

1. En la Web abre **Buscar talleres**. En Android abre **Talleres**.
2. Si hay una moto activa, la búsqueda se inicia con su marca y modelo, y con su año si está registrado. Puedes cambiar esos datos o pulsar **Limpiar filtros** para explorar otros modelos y talleres.
3. Busca por nombre del repuesto o SKU. Puedes acotar por ciudad, barrio, año y tipo de taller. **Buscar cerca de mí** solicita permiso y ordena por distancia aproximada en línea recta. Los talleres sin coordenadas aparecen al final. Puedes usar los filtros manuales si deniegas el permiso.
4. En cada resultado revisa ubicación, tipo de taller, origen declarado, fabricante, garantía, compatibilidad y fecha de actualización del stock. Usa **Cómo llegar**, **Llamar** o **WhatsApp** según la información disponible.

**Servicio autorizado por la marca** identifica un taller cuya afiliación revisó MotoSys. **Original declarado por el taller**, **Alternativo compatible** y **Origen sin verificar** describen el repuesto por separado. Confirma la referencia exacta y la garantía con el taller, especialmente para frenos y otros componentes críticos. El stock de hace siete días o más muestra un aviso de confirmación. Los precios, encargos e instalación se acuerdan directamente con el taller.

La posición del motociclista se pide en primer plano y se redondea antes de consultar el servidor. Se utiliza para ordenar esa búsqueda y su paginación. La API recibe las coordenadas en el cuerpo de la solicitud y no las guarda. **Cómo llegar** comparte el destino público con Google Maps.

## Administradores de taller

1. Inicia sesión con tu cuenta de taller y el código del autenticador. Abre **Taller y facturas** en Web o **Taller** en Android.
2. Usa **Guardar ficha y solicitar publicación**. Escribe ciudad, barrio, dirección y un teléfono o WhatsApp comercial. Escribe los números en formato internacional, por ejemplo `+57` seguido del número completo. Latitud y longitud son opcionales y se indican juntas. Usa las coordenadas del local.
3. Para solicitar acreditación, elige Yamaha, Bajaj o Honda y agrega una nota privada para la revisión. Consulta **Consultar ficha y estado** para ver si la solicitud está pendiente o publicada. Cambiar dirección, coordenadas o marca solicitada vuelve a poner la ficha en revisión.
4. Usa **Guardar repuesto** para crear o reemplazar la ficha por SKU dentro de tu taller. Indica fabricante, origen, disponibilidad y, si aplica, garantía. Escribe cada compatibilidad como `Marca | Modelo | Año`. Separa varias con punto y coma, por ejemplo `Honda | CB125F | 2024; Honda | CB125F | 2025`.
5. Usa **Actualizar disponibilidad** para cambiar el stock por SKU sin volver a capturar la pieza. **Consultar inventario publicado** muestra el catálogo privado, incluidas las fichas preparadas mientras el taller está en revisión.

## Superadministración

1. Crea el taller en **Taller y facturas → Crear taller**. La persona a cargo debe tener una cuenta registrada. Habilita TOTP y asigna el rol `WORKSHOP_ADMIN` a esa cuenta con el taller correspondiente en **Administración → Asignar rol**.
2. Abre **Administración → Solicitudes del directorio** y selecciona el taller en el selector superior. Contrasta dirección y vínculo con un directorio oficial de la marca o una acreditación vigente. La revisión de MotoSys es manual. El alta del taller en el sistema por sí sola no lo publica.
3. En **Revisar publicación del taller**, elige **Aprobar publicación**. Si se verificó una marca, selecciona la marca y registra la fuente privada. Para un afiliado independiente, deja esos campos vacíos. Usa **Retirar del directorio** cuando corresponda.
4. Comprueba la publicación con una cuenta de motociclista. Los talleres pendientes y retirados, las notas de solicitud, el documento del taller y la evidencia de revisión quedan fuera de la búsqueda.

### Activación de TOTP para una cuenta de taller

En una instalación con `TOTP_ENCRYPTION_KEY` configurada, un operador autorizado puede ejecutar el siguiente comando en PowerShell desde la raíz del repositorio. Sustituye el correo y usa el archivo de entorno de la instalación. La cuenta debe existir y no tener TOTP activo.

```powershell
Get-Content -Raw infra/scripts/provision-workshop-mfa.mjs |
  docker compose --env-file infra/.env -f infra/compose.apps.yml exec -T core-nestjs node --input-type=module - taller@example.invalid
```

Entrega la URI al titular mediante un canal privado para que importe el secreto en su autenticador. La activación de TOTP revoca las sesiones previas. La asignación del taller se hace después desde el panel administrativo.

## API y verificación

Las rutas pasan por el proxy con prefijo `/api/core`. Web usa la sesión y el token CSRF. Android usa la sesión Bearer. Los administradores de taller solo pueden escribir dentro del taller asignado.

| Método y ruta | Uso |
| --- | --- |
| `POST /directory/search` | Búsqueda autenticada. Devuelve hasta 20 filas y `nextOffset` para continuar. |
| `GET /workshops/{workshopId}/directory` | Ficha privada y estado de revisión. |
| `PATCH /workshops/{workshopId}/directory` | Guarda la ficha completa y solicita revisión cuando aplica. |
| `GET /workshops/{workshopId}/inventory` | Consulta privada de los SKU del taller. |
| `PATCH /workshops/{workshopId}/inventory` | Crea o reemplaza los datos públicos de un SKU del taller. |
| `PATCH /workshops/{workshopId}/stock` | Cambia disponibilidad y actualiza su fecha. |
| `GET /admin/directory` | Bandeja privada de revisión del superadministrador. |
| `PATCH /admin/directory/{workshopId}` | Publica o retira la ficha y registra la revisión en la auditoría. |

Core aplica al arranque los cambios aditivos en PostgreSQL para incorporar ficha, acreditación, inventario público y año opcional del modelo. Los talleres existentes empiezan pendientes de publicación. Los SKU anteriores siguen disponibles en el catálogo privado y aparecen en la búsqueda cuando se completan sus datos de publicación.

En la demo local que usa los contenedores `motosys-android-demo`, ejecuta `python tests/integration/verify_workshop_directory.py` para comprobar los permisos, la publicación, el mismo SKU en dos talleres, la compatibilidad y el orden por distancia. La prueba prepara datos ficticios y los retira al terminar. En Android, comprueba búsqueda con permiso concedido y denegado. El contrato está en [OpenAPI de Core](openapi/core-nestjs.json).
