import { createPage, getSnapshot, makeDatabase, setProp, getSnapshot as snap } from "../store/doc";

export function createWelcome() {
  if (getSnapshot().pages.size > 0) return null;
  const home = createPage({
    title: "Bienvenue dans Carnet",
    icon: "👋",
    cover: "linear-gradient(135deg,#667eea 0%,#764ba2 100%)",
    initMarkdown: `Carnet est ton espace de notes **local et gratuit**, synchronisé entre ton PC et ton téléphone.

## Les bases

- Tape **/** pour insérer un bloc : titres, listes, cases à cocher, citations, code, tableaux, images, sous-pages, bases de données…
- Tape **@** pour faire un lien vers une autre page.
- Survole un bloc et attrape la poignée **⋮⋮** à gauche pour le déplacer.
- Sélectionne du texte pour le mettre en forme (gras, italique, couleur, lien…).
- **Ctrl K** pour tout rechercher, **Ctrl N** pour une nouvelle page.

## À essayer

- [ ] Ajoute une icône et une couverture à cette page (survole le titre)
- [x] Coche cette case
- [ ] Ouvre la base « Mes tâches » ci-dessous et passe en vue Kanban
- [ ] Connecte ton téléphone : Paramètres & synchro

> 💡 Tout est stocké sur tes appareils. Pense à exporter une sauvegarde de temps en temps (Paramètres → Données).
`,
  });
  const db = createPage({ parentId: home, title: "Mes tâches", icon: "✅" });
  makeDatabase(db, "table");
  const schema = snap().pages.get(db)?.schema ?? [];
  const status = schema.find((p) => p.type === "status");
  const date = schema.find((p) => p.type === "date");
  const today = new Date().toISOString().slice(0, 10);
  const rows: [string, number][] = [
    ["Découvrir Carnet", 1],
    ["Créer ma première page", 0],
    ["Installer l'app sur mon téléphone", 0],
  ];
  for (const [title, st] of rows) {
    const r = createPage({ parentId: db, title });
    if (status?.options) setProp(r, status.id, status.options[st].id);
    if (date) setProp(r, date.id, { start: today });
  }
  return home;
}
