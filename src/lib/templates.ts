import type { ViewType } from "../store/types";
import { createPage, defaultView, uid, updateSchema, updateViews } from "../store/doc";

export interface Template {
  name: string;
  title: string;
  icon: string;
  markdown?: () => string;
  database?: { view: ViewType; setup: (dbId: string) => void };
}

const today = () => new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

export const TEMPLATES: Template[] = [
  {
    name: "Notes de réunion",
    title: "Réunion",
    icon: "🤝",
    markdown: () => `**Date :** ${today()}\n\n**Participants :** \n\n## Ordre du jour\n\n- \n\n## Notes\n\n\n## Décisions\n\n- \n\n## Actions\n\n- [ ] \n`,
  },
  {
    name: "Journal",
    title: "Journal",
    icon: "📔",
    markdown: () => `## ${today()}\n\n### Ce qui s'est passé\n\n\n### Ce dont je suis reconnaissant\n\n1. \n2. \n3. \n\n### Pour demain\n\n- [ ] \n`,
  },
  {
    name: "Projet",
    title: "Projet",
    icon: "🚀",
    markdown: () =>
      `> Résumé du projet en une phrase.\n\n## Objectifs\n\n- \n\n## Périmètre\n\n| Inclus | Exclu |\n| --- | --- |\n|  |  |\n\n## Étapes\n\n- [ ] Cadrage\n- [ ] Réalisation\n- [ ] Livraison\n\n## Ressources\n\n- \n`,
  },
  {
    name: "Liste de courses",
    title: "Courses",
    icon: "🛒",
    markdown: () => `## Frais\n\n- [ ] \n\n## Épicerie\n\n- [ ] \n\n## Maison\n\n- [ ] \n`,
  },
  {
    name: "Suivi de tâches",
    title: "Tâches",
    icon: "✅",
    database: {
      view: "board",
      setup: (dbId) => {
        const prio = uid(6);
        updateSchema(dbId, (s) => [
          ...s,
          {
            id: prio,
            name: "Priorité",
            type: "select",
            options: [
              { id: uid(6), name: "Haute", color: "red" },
              { id: uid(6), name: "Moyenne", color: "orange" },
              { id: uid(6), name: "Basse", color: "gray" },
            ],
          },
        ]);
        updateViews(dbId, (vs) => {
          return [...vs, { ...defaultView("table", []), name: "Toutes les tâches" }];
        });
        createPage({ parentId: dbId, title: "Ma première tâche" });
      },
    },
  },
  {
    name: "Lectures",
    title: "Lectures",
    icon: "📚",
    database: {
      view: "gallery",
      setup: (dbId) => {
        updateSchema(dbId, (s) => [
          ...s.filter((p) => p.type === "title" || p.type === "status"),
          { id: uid(6), name: "Auteur", type: "text" },
          { id: uid(6), name: "Note", type: "select", options: ["⭐", "⭐⭐", "⭐⭐⭐", "⭐⭐⭐⭐", "⭐⭐⭐⭐⭐"].map((n) => ({ id: uid(6), name: n, color: "yellow" as const })) },
          { id: uid(6), name: "Lien", type: "url" },
        ]);
      },
    },
  },
];
