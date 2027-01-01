export const contests = {
  title: "Historial de concursos",
  subtitle: "Revisa concursos a partir de los datos sincronizados de tus perfiles",
  loadError: "No se pudieron cargar los concursos.",
  searchLabel: "Buscar concursos",
  searchPlaceholder: "Buscar concursos",
  contestCount_one: "concurso",
  contestCount_other: "concursos",
  empty: "Aún no hay concursos simulados. Selecciona Sincronizar para actualizar tus datos.",
  noMatch: "Ningún concurso coincide con los filtros actuales.",
  openHistory: "Abrir historial de {{name}}",
  verdict: { AC: "Aceptado", WA: "Respuesta incorrecta", TLE: "Tiempo excedido", RTE: "Error de ejecución", MLE: "Memoria excedida" },
  columns: { contest: "Concurso", actions: "Acciones", judge: "Juez", solved: "Resueltos" }
} as const;
