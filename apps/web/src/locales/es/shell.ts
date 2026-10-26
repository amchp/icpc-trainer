export const shell = {
  nav: {
    findProblems: "Buscar problemas",
    upsolving: "Upsolving",
    contests: "Historial de concursos",
    contestFinder: "Buscar un concurso",
    resources: "Guías",
    animations: "Visualizaciones",
    playground: "Playground",
    team: "Equipo",
    friends: "Amigos",
    judges: "Jueces",
    leaderboard: "Clasificación"
  },
  navDescriptions: {
    findProblems: "Problemas acordes al nivel de tu equipo",
    upsolving: "Termina problemas de concursos que ya hiciste",
    contestFinder: "Concursos que tus amigos no han resuelto",
    contests: "Todos los concursos que tu equipo simuló",
    resources: "Ruta paso a paso de los temas clave",
    animations: "Recorridos interactivos de algoritmos",
    playground: "Ejecuta código contra un juez",
    team: "Administra a tu equipo",
    friends: "Personas cuyos concursos guían tus elecciones",
    leaderboard: "Clasificación por problemas resueltos"
  },
  groups: {
    practice: "Práctica",
    learn: "Aprender",
    community: "Comunidad",
    me: "Yo"
  },
  sections: {
    contestsLabel: "Herramientas de concursos",
    peopleLabel: "Personas",
    contestFinder: "Buscar un concurso",
    contests: "Historial de concursos",
    team: "Equipo",
    friends: "Amigos"
  },
  signIn: "Iniciar sesión",
  signInProgress: "Inicia sesión para guardar tu progreso",
  sync: "Sincronizar",
  primaryNavigation: "Principal",
  mobileNavigation: "Principal",
  userMenu: {
    judges: "Jueces",
    switchLanguage: "Switch to English"
  },
  palette: {
    open: "Buscar",
    label: "Buscar páginas y guías",
    placeholder: "Ir a una página o guía…",
    empty: "Sin resultados",
    guidesGroup: "Guías",
    accountGroup: "Cuenta",
    navigateHint: "para moverte",
    selectHint: "para abrir",
    closeHint: "para cerrar"
  },
  preparingSession: "Preparando tu sesión...",
  loadingAccount: "Cargando tu cuenta...",
  judgeNotConnectedTitle: "La autenticación de {{judge}} no está conectada",
  judgeNotConnectedDescription: "{{judge}} tiene concursos simulados guardados. Vuelve a conectarlo desde Jueces para sincronizar datos nuevos.",
  syncProgress: {
    regularCatalog: "Sincronización del catálogo regular",
    contests: "Sincronización de concursos",
    submissions: "Sincronización de envíos de usuarios",
    step_one: "paso",
    step_other: "pasos",
    contest_one: "concurso",
    contest_other: "concursos",
    user_one: "usuario",
    user_other: "usuarios",
    sync_one: "sincronización",
    sync_other: "sincronizaciones",
    left: "Quedan {{count}} {{unit}}",
    error: "No se pudo sincronizar {{judge}}",
    complete: "Sincronización de {{judge}} completada",
    completion: {
      contest_one: "{{value}} concurso nuevo/actualizado",
      contest_other: "{{value}} concursos nuevos/actualizados",
      problem_one: "{{value}} problema importado",
      problem_other: "{{value}} problemas importados",
      inserted_one: "{{value}} envío nuevo",
      inserted_other: "{{value}} envíos nuevos",
      updated_one: "{{value}} envío actualizado",
      updated_other: "{{value}} envíos actualizados",
      contests: "Concursos: {{value}}",
      problems: "Problemas: {{value}}",
      submissions: "Envíos: {{inserted}}, {{updated}}",
      description: "{{contests}}. {{problems}}. {{submissions}}."
    }
  }
} as const;
