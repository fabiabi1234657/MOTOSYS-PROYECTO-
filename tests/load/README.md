# Verificación aislada de MotoSys

Las pruebas de esta carpeta crean cuentas, motos y eventos ficticios en bases temporales, dentro de una red sin puertos publicados. Utilizan las imágenes locales de MotoSys y los archivos actuales del repositorio. Ejecuta los comandos desde la raíz del proyecto con Docker iniciado. La prueba HTTPS usa el certificado local de `infra/tls`.

## Registro, sesión y reintento

```powershell
$proyecto = 'motosys-proxycheck-' + [guid]::NewGuid().ToString('N').Substring(0, 8)
$compose = @('compose','-p',$proyecto,'-f','tests/load/compose.registration.yml','-f','tests/load/compose.proxy.yml')
try {
    docker @compose up -d --wait --pull never
    if ($LASTEXITCODE -ne 0) { throw 'Falló el arranque' }
    docker @compose exec -T -e ATTEMPTS=11 verifier node /checks/proxy-registration.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Falló el cliente A' }
    docker @compose exec -T verifier-b node /checks/proxy-registration.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Falló el cliente B' }
} finally {
    docker @compose down -v
}
```

El primer cliente debe obtener diez altas y un HTTP 429. El segundo debe poder registrarse y comprobar que el reintento del gasto deja una fila. El cierre repetido de una sesión revocada debe retirar las cookies.

## Comprobaciones adicionales

- **Java.** Genera `services/notify-java/target/notify-java.jar`, define `MOTOSYS_LOAD_NOTIFICATIONS_TOKEN` con un valor temporal y añade `-f tests/load/compose.notify.yml` a los argumentos. Ejecuta el cliente B con `-e CHECK_NOTIFY=1`. La prueba sube cuatro archivos de 2 MiB en paralelo, lista y verifica una descarga, y lanza 120 consultas con cuatro simultáneas. Usa `docker stats` mientras corre para medir la memoria. La escucha de RabbitMQ está desactivada en este escenario.
- **Gastos mensuales.** Define `MOTOSYS_LOAD_CLICKHOUSE_PASSWORD` con un valor temporal y añade `-f tests/load/compose.analytics.yml`. Ejecuta el cliente B con `-e CHECK_ANALYTICS=1`. La prueba registra un gasto y un mantenimiento, espera su proyección a ClickHouse y verifica que el filtro mensual devuelve únicamente el gasto. Después envía una ráfaga de 20 gastos, espera su proyección y lanza dos recomendaciones simultáneas sobre una moto con seis mantenimientos.

Usa estos entornos por separado de un Compose activo que utilice la misma red de ingreso.

Con ambas configuraciones, combina los dos indicadores en el cliente B. También se comprueba que todos los avisos de la ráfaga lleguen al propietario durante la ventana de la prueba.
