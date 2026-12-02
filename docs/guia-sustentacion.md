# Sustentación de MotoSys

## Recorrido de diez minutos

| Tiempo | Qué mostrar | Qué demostrar |
| --- | --- | --- |
| 0:00 a 1:00 | Portada institucional de la Uniputumayo y problema del motociclista | MotoSys reúne kilometraje, mantenimientos, gastos y próximos servicios. |
| 1:00 a 3:00 | Diagrama de arquitectura y conexiones | Identificar los tres servicios de aplicación y los cinco motores de datos. Explicar qué responsabilidad tiene cada componente. |
| 3:00 a 6:30 | Demo desde Mi Moto | Consultar odómetro y recomendación, registrar un tanqueo y comprobar el nuevo evento en el historial. Abrir un documento o recordatorio para mostrar Notificaciones. |
| 6:30 a 8:00 | Estado de servicios y evidencia de registro | Mostrar el estado del entorno y el resultado de las altas por HTTP comprobadas en PostgreSQL. |
| 8:00 a 10:00 | Decisiones y preguntas | Explicar por qué cada motor cumple una función diferente y cómo cambia la recomendación cuando hay suficiente historial. |

Preparar las diapositivas con el formato oficial que entregue la Uniputumayo. Usar el diagrama del proyecto y capturas del recorrido. El docente se corrigió al final del primer audio y aclaró que en Arquitectura se demuestran servicios operativos. En el segundo audio mencionó las 1.000 altas como expectativa por confirmar. Confirmar qué componentes cuenta el docente entre sus cinco servicios.

## Prueba de 1.000 altas HTTP

La prueba detalla altas reales de cuentas RIDER por la API, además del registro de carga mixta existente. Usa una base PostgreSQL y un Redis exclusivos, una red interna sin puertos publicados, cuatro solicitudes concurrentes y cien orígenes de bucle local. Cada origen envía 10 solicitudes. El intento adicional desde uno de ellos debe devolver HTTP 429 y dejar intacto el total persistido. Así se comprueba el registro con varios clientes y el límite que se aplica a un solo cliente.

Desde la raíz, con Docker Desktop activo y las imágenes de PostgreSQL, Redis y núcleo disponibles:

```powershell
$proyecto = 'motosys-registro-' + ([guid]::NewGuid().ToString('N').Substring(0, 10))
$compose = @('compose', '-p', $proyecto, '-f', 'tests/load/compose.registration.yml')
try {
    docker @compose up -d --wait --pull never
    if ($LASTEXITCODE -ne 0) { throw 'Falló el arranque de la prueba.' }
    docker @compose exec -T core node /app/register-load.mjs
    if ($LASTEXITCODE -ne 0) { throw 'La prueba no cumplió sus aserciones.' }
} finally {
    docker @compose down -v
}
```

Esta medición cubre el registro directo en NestJS con PostgreSQL y Redis. La demostración de Web, notificaciones y analítica se realiza en el entorno completo. Si se intenta registrar 1.000 usuarios desde una sola IP en el entorno normal, el límite existente es de 10 altas por cada ventana de cinco minutos.

## Resultado comprobado

La ejecución del 30 de noviembre de 2026 devolvió HTTP 201 en las 1.000 solicitudes en 13,89 segundos. PostgreSQL guardó 1.000 cuentas con correos únicos. El intento adicional desde el mismo origen devolvió HTTP 429. El entorno se retiró después de comprobar el resultado. [Salida de la prueba](carga-registro.json).
