export const judgeTutorial = {
  tutorialPage: {
    qoj: {
      back: "Conectar QOJ",
      title: "Crear una credencial de cookies de QOJ",
      subtitle: "Usa Chrome DevTools para copiar los campos de tu cookie de sesión de QOJ en ICPC Trainer.",
    },
    codeforces: {
      back: "Conectar Codeforces",
      title: "Crea una clave API de Codeforces",
      subtitle: "Usa una clave exclusiva para ICPC Trainer para poder revocarla sin afectar a otras aplicaciones."
    },
    leetcode: {
      back: "Conectar LeetCode",
      title: "Importa los problemas resueltos de LeetCode desde CLIST",
      subtitle: "Vincula tu usuario de LeetCode con CLIST y conecta CLIST con Trainer. Si ya lo vinculaste, empieza en el paso 3."
    },
    zoom: "Ampliar captura · {{alt}}",
    close: "Cerrar",
    history: {
      title: "Importa problemas anteriores de LeetCode",
      back: "Conectar LeetCode",
      subtitle: "Copia tu historial y revisa los problemas antes de guardarlos. Las capturas usan datos de ejemplo. Haz clic en ellas para ampliarlas. En Mac, usa ⌘ en lugar de Ctrl."
    },
    steps: {
      home: { title: "Inicia sesión en QOJ", description: "Abre <page>QOJ</page> e inicia sesión con la cuenta que quieres conectar.", alt: "Navegación y anuncios de QOJ" },
      settings: { title: "Abre la configuración de tu perfil", description: "En tu perfil, selecciona Settings en la fila que está encima de tu nombre.", alt: "Pestaña Settings del perfil de Codeforces" },
      api: { title: "Elige API", description: "En la configuración, selecciona API junto a General.", alt: "Pestaña API seleccionada" },
      addKey: { title: "Añade una clave API", description: "Selecciona Add API key encima de la lista de claves.", alt: "Enlace Add API key con un signo más verde" },
      nameKey: { title: "Dale un nombre a la clave", description: "Escribe ICPC Trainer como nombre. Confirma tu contraseña solo en Codeforces.", alt: "Campos de nombre y contraseña vacíos" },
      generate: { title: "Genera la clave y conecta tu cuenta", description: "Selecciona Generate. Ingresa tu usuario, clave API y secreto API en el <page>formulario de Codeforces</page>. Mantén el secreto en privado.", alt: "Botón Generate de Codeforces" },
      resource: { title: "Busca LeetCode en CLIST", description: "Inicia sesión y abre <page>la configuración de cuentas de CLIST</page>. En Resource, busca leetcode.com y selecciónalo.", alt: "Búsqueda de leetcode.com en Resource" },
      handle: { title: "Añade tu usuario", description: "Escribe tu usuario de LeetCode y selecciona Add. Verifica el perfil antes de continuar. La vinculación puede asociar ambas cuentas públicamente.", alt: "Formulario de CLIST con Resource, Handle y Add" },
      clistKey: { title: "Busca tu clave API de CLIST", description: "Abre la <page>documentación de la API de CLIST</page> con la sesión iniciada. En Authentication, selecciona “here” en la línea de ApiKey. Mantén tu clave en privado.", alt: "Enlace a la clave en la documentación de CLIST" },
      copyClistUsername: {
        title: "Copia tu usuario de CLIST",
        description: "En «How to use?», busca <code>Authorization: ApiKey example:…</code>. Copia solo el nombre entre <code>ApiKey</code> y los dos puntos que siguen. Aquí aparece <code>example</code>. Usa tu propio usuario de CLIST.",
        alt: "El usuario example aparece resaltado antes de los dos puntos en la línea de autorización de CLIST"
      },
      enterClistUsername: {
        title: "Pega el nombre en Usuario de CLIST",
        description: "Abre el <page>formulario de LeetCode</page> y pega el nombre en Usuario de CLIST. Tu usuario de LeetCode puede ser diferente. Deja abiertas ambas pestañas.",
        alt: "Formulario de Trainer con example en Usuario de CLIST y la clave aún en blanco"
      },
      copyClistKey: {
        title: "Copia solo la clave API",
        description: "Vuelve a CLIST y copia los 40 caracteres que siguen a los dos puntos después de tu usuario. Excluye los dos puntos, el usuario y <code>Authorization: ApiKey</code>. Por privacidad, ocultamos la parte central de la clave en la captura.",
        alt: "La parte resaltada después del usuario y los dos puntos es la clave API, parcialmente oculta"
      },
      connect: {
        title: "Pega la clave y conecta tu cuenta",
        description: "Vuelve a Trainer y pega la clave en Clave API de CLIST. Trainer la oculta con puntos. Selecciona Conectar y sincronizar para cargar los problemas resueltos.",
        alt: "Formulario de Trainer con el usuario de CLIST y la clave oculta en el campo Clave API de CLIST"
      },
      inspect: { title: "Abre QOJ e inspecciona la página", description: "Inicia sesión en QOJ con la cuenta que quieres sincronizar. Haz clic derecho en la página y selecciona Inspeccionar.", alt: "Página principal de QOJ con el menú contextual abierto sobre Inspeccionar" },
      application: { title: "Cambia a Application", description: "En Chrome DevTools, selecciona la pestaña Application en la barra superior.", alt: "Chrome DevTools abierto con la pestaña Application disponible" },
      cookies: { title: "Abre las cookies de QOJ", description: "En Storage, expande Cookies y selecciona https://qoj.ac.", alt: "Panel Application de Chrome DevTools con Cookies seleccionado en la barra lateral de Storage" },
      copy: {
        title: "Copia los valores de las cookies",
        description: "Copia el valor de la columna Value de <code>__Host-UOJREMEMBER</code> o <code>__Host-UOJSESSID</code> en el campo correspondiente del <page>formulario de QOJ</page>. La cookie de recordar sesión funciona por sí sola. Ingresa tu usuario por separado. Mantén los valores en privado.",
        alt: "Ejemplo de cookies de QOJ con valores ocultos",
      },
      profile: {
        title: "Abre tu perfil de Codeforces",
        description: "Inicia sesión en <page>Codeforces</page> y selecciona tu usuario junto a Logout.",
        alt: "Enlace al perfil en la barra superior de Codeforces",
      },
      statusJson: {
        title: "Copia la lista completa de LeetCode",
        description: "Inicia sesión en LeetCode y abre el <page>JSON de problemas</page> en el mismo navegador. Haz clic en el texto, pulsa <kbd>Ctrl+A</kbd> para seleccionarlo todo y luego <kbd>Ctrl+C</kbd> para copiarlo.",
        alt: "Texto JSON seleccionado en el navegador. El campo num_solved muestra 415 problemas resueltos de ejemplo."
      },
      pasteJson: {
        title: "Pega el JSON en Trainer",
        description: "Abre el <page>importador</page>, haz clic en el recuadro azul y pulsa <kbd>Ctrl+V</kbd>. Trainer lee el texto en tu dispositivo y muestra una vista previa. El JSON puede contener datos de tu cuenta. No lo compartas.",
        alt: "Importador de Trainer con el recuadro azul para pegar el JSON de LeetCode."
      },
      checkJson: {
        title: "Revisa el total y confirma",
        description: "Compara el total de problemas únicos con <page>tu progreso en LeetCode</page>. En el ejemplo hay 415 resueltos, 9 ya registrados y 406 nuevos. Si faltan problemas, comprueba tu cuenta y vuelve a copiar el texto completo. Cuando la lista coincida, pulsa <strong>Marcar como completados</strong>.",
        alt: "Vista previa de 415 problemas únicos, 9 ya completados y el botón Marcar como completados para los 406 nuevos."
      }
    }
  }
} as const;
