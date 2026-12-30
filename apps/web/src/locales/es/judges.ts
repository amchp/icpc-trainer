export const judges = {
  requiredTitle: "Conecta un juez para comenzar",
  required: {
    upsolving: "Upsolving usa los envíos de tus perfiles para mostrar problemas de concursos simulados. Conecta un juez, agrega tus perfiles y sincroniza para llenar esta tabla.",
    contests: "Esta tabla usa datos de concursos sincronizados desde tus jueces. Conecta un juez y sincroniza tus concursos para verlos aquí.",
    profiles: "Conecta un juez para agregar tus perfiles y seguir los problemas resueltos y tu progreso en upsolving.",
    contestFinder: "Conecta un juez para sincronizar la participación de tus amigos y encontrar concursos para practicar. Los datos guardados siguen disponibles abajo.",
    friends: "Conecta un juez para sincronizar los envíos y la participación de tus amigos en concursos. Puedes administrar tus amigos abajo."
  },

  connectJudge: "Conectar juez",
  handle: "Handle",
  allowQojCatalogSync: "Permitir que ICPC Trainer use mi sesión de QOJ para actualizar el catálogo compartido de concursos.",
  qojExpired: "Tu sesión de QOJ venció. Pega cookies nuevas para reanudar la sincronización.",
  reconnectQoj: "Volver a conectar QOJ",
  apiKey: "Clave de API",
  apiSecret: "Secreto de API",
  enter: "Entrar",
  back: "Volver a la selección de juez",
  tutorial: "Guía de configuración paso a paso",
  tutorialLabel: "Abrir el tutorial de configuración de {{judge}}",
  connectError: "No se pudo conectar {{judge}}",
  serverUnavailable: "No se pudo conectar al servidor de ICPC Trainer. Verifica que el backend local esté ejecutándose e intenta conectar el juez de nuevo.",
  invalidCredentials: "El juez rechazó estas credenciales. Revisa los valores ingresados e inténtalo de nuevo.",
  connectionFailed: "La conexión falló."
} as const;
