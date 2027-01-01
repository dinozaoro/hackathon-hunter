# Hackathon Hunter

Cherche chaque jour des hackathons et les enregistre dans `data/`. Le tableau de bord [hackathon-hunter-web](https://github.com/dinozaoro/hackathon-hunter-web) lit ces fichiers.

[![CI](https://github.com/dinozaoro/hackathon-hunter/actions/workflows/ci.yml/badge.svg)](https://github.com/dinozaoro/hackathon-hunter/actions/workflows/ci.yml)
[![Hunt](https://github.com/dinozaoro/hackathon-hunter/actions/workflows/hunt.yml/badge.svg)](https://github.com/dinozaoro/hackathon-hunter/actions/workflows/hunt.yml)

| Source | Lecture |
| --- | --- |
| `mlh` | JSON intégré aux pages de la saison en cours, toutes les pages |
| `devfolio` | JSON intégré à la page des hackathons (ouverts et à venir) |
| `devpost` | API JSON publique, toutes les pages |
| `presse` | Flux RSS de Newsmada, toujours marqué « À vérifier » |

- `data/hackathons.json` : les hackathons, sans doublons, gardés 30 jours après leur fin.
- `data/status.json` : résultat de la dernière exécution, source par source.

Une source en panne n'arrête pas les autres : ses anciens résultats sont conservés et l'erreur est notée dans `status.json`. De même, une fiche illisible est ignorée et signalée, sans perdre le reste de sa source.

## Utilisation

Node.js 24 ou plus récent.

```bash
npm ci
npm run hunt       # met à jour data/
npm run typecheck
npm test
```

Le workflow `Hunt` s'exécute tous les jours vers 6 h (heure de Madagascar) et peut être lancé à la main depuis l'onglet Actions.
