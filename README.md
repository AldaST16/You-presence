# You Presence

**YouMusic · 2.0.5 beta 6** muestra en Discord la canción, el artista, la portada y el progreso de YouTube Music. Funciona en Brave y Chrome, tanto en una pestaña de [YouTube Music](https://music.youtube.com/) como en su aplicación web instalada en el mismo perfil. Se ejecuta en el navegador sin un programa auxiliar de Windows.

La integración con Discord es experimental. Discord documenta el permiso de presencia para su Social SDK. El envío directo desde una extensión por la ruta de sesiones sin cliente está descrito por la comunidad. Puede fallar, estar restringido o cambiar. Conviene confirmar con Discord que el uso esté permitido antes de considerar cualquier distribución.

## Instalar desde GitHub

1. En GitHub elige **Code → Download ZIP** y extrae el archivo en una carpeta estable.
2. Abre `brave://extensions` o `chrome://extensions`, activa el modo de desarrollador y pulsa **Cargar extensión sin empaquetar**.
3. Selecciona la carpeta **`Extension`** que contiene `manifest.json` y `config.js`. La extensión ya incluye el identificador público de la aplicación de Discord. La extensión requiere Chromium 120 o posterior.
4. Recarga YouTube Music y reproduce una canción. Abre YouMusic y pulsa **Conectar y compartir en Discord** si aún no has vinculado tu cuenta. Revisa los permisos antes de autorizar.
5. Comprueba que el panel muestra **Actividad enviada a Discord** y revisa tu perfil. La visibilidad depende de tus ajustes de actividad en Discord.

## Actualizar una instalación existente

Copia el contenido completo de `Extension`, incluido `config.js`, en la carpeta que usaste para cargar la extensión. Pulsa **Volver a cargar** en `brave://extensions` o `chrome://extensions`. Después recarga YouTube Music una vez. Desinstalar la extensión borraría las preferencias y la clave de almacenamiento local.

## Usar otra aplicación de Discord (opcional)

1. Desconecta la cuenta antes de cambiar de aplicación. Usa [config.example.js](config.example.js) como plantilla para cambiar el identificador en `Extension/config.js` y vuelve a cargar la extensión. Nunca introduzcas contraseñas, tokens ni secretos de cliente en el código.
2. Ve al [portal de aplicaciones](https://discord.com/developers/applications) y elige tu aplicación → OAuth2.
3. En **Redirecciones** pulsa **Añadir Redirect**, pega la dirección exacta de abajo, activa **Cliente público** y guarda los cambios. Hazlo solo si tu aplicación admite ser cliente público. Esta opción se aplica a toda la aplicación de Discord. No restablezcas la clave secreta.
4. Si Discord exige habilitar el Social SDK, revisa los requisitos y los términos en el portal. Describe el proyecto como lo que es. Si la integración para música no reúne los requisitos, consulta con el soporte de Discord antes de continuar.
5. Recarga una sola vez las pestañas o ventanas de YouTube Music que ya estaban abiertas. Reproduce música y comprueba que el panel muestra el título y artista, aunque aún no hayas autorizado Discord.
6. En el panel de YouMusic pulsa **Conectar y compartir en Discord**. Revisa el nombre de tu aplicación y los permisos en la ventana de Discord. Solo tú decides si autorizas. Al aceptar, se intentará compartir automáticamente la pista activa y las siguientes.
7. **Actividad enviada a Discord** significa que hubo una respuesta satisfactoria del servicio. Comprueba la visibilidad en tu perfil y revisa la privacidad de actividad en Discord si hace falta. Prueba cambiar de pista y pausar.

Dirección para **Redirecciones** de OAuth2

```text
https://gblmdjbiiohbhmemakeflgjgnobhcgkb.chromiumapp.org/discord
```

La URL se obtiene del ID de la extensión de Chrome. El ID público de la aplicación de Discord es otro. No compartas contraseñas, códigos de autorización, enlaces de retorno con parámetros ni tokens.

## Uso diario

Con la autorización vigente, Chrome recuerda la opción de compartir. Utiliza el menú de extensiones → **YouMusic** para ver el estado, pausar el envío, mostrar el progreso, enlazar la canción o cambiar lo que aparece en la lista de miembros. Puedes fijar YouMusic a la barra de herramientas. Al pausar la música, cerrar la pestaña o aparecer un anuncio se intenta retirar la actividad. Si hay varias fuentes, tiene prioridad la última que comenzó a reproducir.

YouMusic deja 5,1 segundos entre envíos a Discord. Si saltas de pista durante ese intervalo, solo envía la última cuando termina la espera. Pasado ese tiempo, envía el cambio en cuanto lo detecta. Si el enlace cambia antes que el título o la portada, vuelve a leer el reproductor a los 520 ms. YouMusic da prioridad a la imagen asociada a la pista actual. Si solo encuentra la portada de la pista anterior y no puede confirmar que sea del mismo disco, envía la canción sin imagen hasta que se cargue la nueva.

En caso de desconexión o cierre abrupto del navegador, la actividad anterior puede quedar visible hasta que caduque en Discord. No hay garantía de que Discord muestre la portada, el enlace ni la barra de tiempo en todos los clientes.

## Ayuda y desconexión

- Si cierras la ventana de Discord, puedes volver a pulsar **Conectar y compartir en Discord**. Si el navegador no informa del cierre, pulsa **Cancelar espera** en ese mismo botón. El intento también caduca a los tres minutos. YouMusic ignora respuestas posteriores a la cancelación y solo vuelve a solicitar acceso cuando lo pides.
- Si ves **Discord no concedió el permiso de presencia**, revisa **Juegos → Social SDK → Primeros pasos** en el portal. El consentimiento del usuario y el alta de la aplicación son distintos. El formulario de alta solicita datos de contacto y presupone un juego. No inventes datos. Consulta con [soporte de Discord para desarrolladores](https://support-dev.discord.com/hc/requests/new) si admiten este uso en una extensión de música. Repetir la autorización sin cambiar el acceso de la aplicación puede dar el mismo resultado.
- Si la conexión se interrumpe, comprueba el perfil de Chrome, la dirección de retorno y **Cliente público**. Si la ventana de Discord indica que el permiso no está disponible o devuelve un error 403, no intentes forzar el acceso.
- Si una pista tarda en cambiar, espera unos segundos. Ante una respuesta 429 se respeta el tiempo de espera que indique Discord.
- Usa **Desconectar cuenta** antes de desinstalar. Se intenta cerrar la sesión y revocar el permiso, y se eliminan las credenciales locales. También puedes quitarlas desde Ajustes de usuario → Aplicaciones autorizadas en Discord.

## Datos y límites

La extensión lee los datos de reproducción de music.youtube.com. No se activa en incógnito. Mantiene temporalmente la pista activa por pestaña en memoria, sin historial de escucha. Cuando autorizas el envío, comunica directamente a Discord el título, el artista, el álbum y la URL de la portada cuando existen, junto con las opciones de tiempo y enlace que tengas habilitadas. La visibilidad depende de tus ajustes en Discord.

El permiso solicitado es `openid sdk.social_layer_presence`. Incluye funciones de amigos y relaciones. Esta implementación no hace solicitudes para leer ni modificar amistades. No usa cookies de Discord en sus llamadas de red. La ventana oficial de autorización sí puede usar tu sesión iniciada.

El permiso de renovación y el identificador de sesión se guardan cifrados con AES-GCM y una clave local no exportable en el perfil de Chrome. La protección no impide el acceso de alguien que controle el perfil o modifique el código de la extensión. El permiso de acceso temporal y las pistas permanecen en memoria. No hay un servidor propio ni analítica de terceros.

## Para revisar el código

Las pruebas simulan el navegador y Discord. Puedes ejecutarlas desde la raíz del repositorio con Node.js 24, sin instalar dependencias, conectar una cuenta ni acceder a la red.

```sh
node --test pruebas.mjs
```

Las pruebas importan el mismo archivo `Extension/config.js` que usa la extensión. Las respuestas de Discord se simulan en memoria.

- [OAuth2 de Discord](https://docs.discord.com/developers/topics/oauth2)
- [Permisos de presencia del Social SDK](https://docs.discord.com/developers/discord-social-sdk/core-concepts/oauth2-scopes)
- [Términos del Social SDK](https://support-dev.discord.com/hc/en-us/articles/30225844245271-Discord-Social-SDK-Terms)
- [Sesiones de presencia descritas por la comunidad](https://docs.discord.food/resources/presence)
- [API de identidad de Chrome](https://developer.chrome.com/docs/extensions/reference/api/identity)
