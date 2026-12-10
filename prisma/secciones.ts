/**
 * Secciones deportivas reales del club, con su responsable.
 * Las usan tanto los datos de demostración como el arranque de producción.
 * Los textos son neutros a propósito: cada responsable los completará.
 */
export type SeccionClub = { slug: string; name: string; icon: string; tagline: string; responsables: string };

export const SECCIONES_CLUB: SeccionClub[] = [
  { slug: "ciclismo", name: "Ciclismo", icon: "Bike", tagline: "Carretera, montaña y marchas cicloturistas.", responsables: "Ignacio Bujedo Andres" },
  { slug: "baloncesto", name: "Baloncesto", icon: "Dribbble", tagline: "Entrenamientos y competición.", responsables: "Carlos Bodrega y Rodrigo" },
  { slug: "futbol", name: "Fútbol", icon: "Goal", tagline: "Partidos, ligas y torneos.", responsables: "Francisco Luis Morales Luengo" },
  { slug: "crossfit", name: "CrossFit", icon: "Dumbbell", tagline: "Preparación física funcional.", responsables: "Georgi Ivanov" },
  { slug: "atletismo", name: "Atletismo", icon: "Footprints", tagline: "Pista, ruta y campo a través.", responsables: "Jaime Domínguez Ibañez" },
  { slug: "carreras-verticales", name: "Carreras verticales y TCA", icon: "TrendingUp", tagline: "Subidas a rascacielos y pruebas de bomberos.", responsables: "Jose Antonio Gomez Milara" },
  { slug: "golf", name: "Golf", icon: "Flag", tagline: "Salidas, torneos y aprendizaje.", responsables: "Carlos Tejeda Martín" },
  { slug: "futbol-sala", name: "Fútbol sala", icon: "Goal", tagline: "Liga y torneos de fútbol sala.", responsables: "Raul Moraga Corrales" },
  { slug: "montana", name: "Montaña", icon: "Mountain", tagline: "Senderismo, alpinismo y escalada.", responsables: "Raul Estevez" },
  { slug: "fronton", name: "Frontón", icon: "Circle", tagline: "Pelota y frontón.", responsables: "Jesus Miguel Garcia Antoranz" },
  { slug: "padel", name: "Pádel", icon: "Racket", tagline: "Liga interna y torneos.", responsables: "Pablo Gregorio" },
];

export const descripcionSeccion = (s: SeccionClub) =>
  `Sección de ${s.name.toLowerCase()} del Club Deportivo Bomberos de Madrid.\n\nResponsable: **${s.responsables}**. Muy pronto publicaremos aquí los horarios, los lugares de entrenamiento y las próximas actividades de la sección.`;
