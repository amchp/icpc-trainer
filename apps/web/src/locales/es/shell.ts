export const shell = {
  siteHelp: "Ayuda del sitio",
  feedback: {
    label: "¿Tienes comentarios? Escríbenos a",
    subject: "Comentarios sobre ICPC Trainer"
  },
  home: {
    title: "¿Qué te gustaría hacer?",
    noJudgeSubtitle: "Conecta un juez para sincronizar tu entrenamiento o empieza a aprender de inmediato.",
    activitiesLabel: "Elige tu próxima actividad",
    loading: "Cargando tus opciones…",
    connectionError: "No pudimos comprobar tus conexiones con los jueces. Inténtalo de nuevo para ver todas tus opciones. Puedes conectar un juez o aprender.",
    activities: {
      findProblems: { title: "Buscar problemas", description: "Encuentra tu próximo problema por dificultad, juez o tema." },
      upsolving: { title: "Upsolving", description: "Termina los problemas pendientes de concursos que tus perfiles han simulado." },
      recentlySolved: { title: "Resueltos recientemente", description: "Revisa los últimos problemas que resolviste y anota lo que aprendiste." },
      findContest: { title: "Buscar concurso", description: "Descubre concursos que no has hecho a partir de la participación de tus amigos." },
      learn: { title: "Aprender", description: "Sigue una guía de aprendizaje o explora una visualización de algoritmos." },
      addProfiles: { title: "Agregar perfiles", description: "Agrega tus propios handles de jueces para seguir tus problemas resueltos y tu progreso de upsolving." },
      addFriends: { title: "Agregar amigos", description: "Agrega los handles de tus amigos para descubrir concursos donde practicar." },
      connectJudge: { title: "Conectar un juez", description: "Conecta Codeforces o QOJ para sincronizar tus perfiles e historial de concursos." }
    }
  },
  nav: {
    revisits: "Problemas para repasar",
    weakTopics: "Temas por mejorar",
    findProblems: "Problemas",
    upsolving: "Upsolving",
    contests: "Contests",
    recap: "Resumen semanal",
    contestFinder: "Buscar un concurso",
    resources: "Guías",
    animations: "Visualizaciones",
    profiles: "Perfiles",
    friends: "Amigos",
    judges: "Jueces",
    leaderboard: "Clasificación"
  },
  navDescriptions: {
    revisits: "Recuerda soluciones difíciles de tu diario",
    weakTopics: "Identifica qué te cuesta y practica a tu nivel",
    recap: "Revisa los envíos del equipo y compara el progreso semanal",
    findProblems: "Descubre problemas y continúa con el upsolving",
    upsolving: "Termina problemas de concursos que ya hiciste",
    contestFinder: "Encuentra concursos que no has hecho",
    contests: "Busca contests y revisa tu progreso",
    resources: "Ruta paso a paso de los temas clave",
    animations: "Recorridos interactivos de algoritmos",
    profiles: "Administra tus cuentas de jueces",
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
    profiles: "Perfiles",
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
    closeHint: "para cerrar",
    guideStep: "Guía {{step}} de {{total}}",
    judgesDescription: "Conecta tus cuentas de Codeforces y QOJ"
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
