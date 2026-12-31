# Documents et ressources

Ce dossier rassemble les livrables et ressources de recherche de Confluence Chess. Les fichiers fournis sont conservés dans leur format d’origine.

## Rapport et spécifications

| Fichier | Description |
| --- | --- |
| [Confluence_Chess_Final_Report_EN.docx](reports/Confluence_Chess_Final_Report_EN.docx) | Rapport final en anglais. |
| [Descriptif du projet V2](specifications/Descriptif_Projet_Confluence_Chess_V2%20%281%29.docx) | Descriptif du projet déjà présent dans le dossier initial. |

## Notebooks

| Fichier | Description |
| --- | --- |
| [Confluence_Game_Design_.ipynb](notebooks/Confluence_Game_Design_.ipynb) | Conception de la variante, choix des pièces et expériences sur les règles. |
| [Confluence_Chess.ipynb](notebooks/Confluence_Chess.ipynb) | Étude des agents IA et comparaison des budgets de recherche. |

Les notebooks peuvent être consultés sur GitHub ou ouverts dans Jupyter. Leurs sorties existantes sont conservées ; ils n’ont pas été réexécutés lors de leur ajout. Les dépendances et chemins propres aux expériences sont à vérifier avant toute exécution locale.

## Archives originales

| Fichier | Contenu |
| --- | --- |
| [Confluence_Sources.zip](archives/Confluence_Sources.zip) | Résultats CSV, sources Python et C++ des expériences, et fichier `LIRE.txt`. |
| [Confluence_Chess_AI_Engine.zip](archives/Confluence_Chess_AI_Engine.zip) | Moteur et agents JavaScript de référence, scripts de simulation, de comparaison et de trace. |

Ces archives constituent des ressources de référence. Elles ne sont pas chargées par l’application et ne remplacent pas les modules de `public/game/`. Pour les explorer, extrayez-les dans un dossier distinct et consultez leurs fichiers avant d’exécuter leurs scripts.

## Code de l’application

Le démarrage reste `npm start` depuis la racine du dépôt. Les instructions d’utilisation figurent dans le [README principal](../README.md), les règles dans [GAME_RULES.md](../GAME_RULES.md) et l’architecture dans [ARCHITECTURE.md](../ARCHITECTURE.md).
