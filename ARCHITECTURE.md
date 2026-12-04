# Architecture

## Composants

| Composant | Responsabilité |
| --- | --- |
| `public/game/engine.js` | Positions, génération des coups légaux, exécution, échec, relais, résultat et notation. Utilisé par le navigateur, les simulations et le serveur. |
| `public/game/ai.js` et `worker.js` | Agents Random et MCTS, simulations, collecte des mesures et exécution dans un Web Worker. |
| `public/board.js` et `public/game-view.js` | Échiquier, entrées souris, clavier et tactiles, historique, mode local et client des salles. |
| `public/events-view.js` et `public/lab-view.js` | Interfaces événementielles et expérimentales. |
| `server/index.js` | HTTP, fichiers statiques, validation de requêtes, diffusion des changements par SSE et limitation de débit. |
| `server/store.js` | Persistance, autorisation par jeton, cycle des matchs et des événements, gestion du chronomètre et transaction de matchmaking. |

Le projet utilise des modules JavaScript natifs et des annotations JSDoc pour les structures du moteur. Les quatre modes partagent ainsi les mêmes règles et l’application démarre sans compilation ni téléchargement de dépendances. Node et SQLite simplifient le déploiement sur une seule machine pour un hackathon. Des requêtes POST transmettent les actions et SSE signale aux joueurs et spectateurs qu’un nouvel état est disponible. EventSource gère la reconnexion automatique. Les clients récupèrent ensuite l’état courant et le rôle depuis le serveur.

## Modèle de données et concurrence

Les migrations SQL s’exécutent automatiquement dans l’ordre. Les tables `events` et `sessions` portent les paramètres, `participants` conserve les pseudonymes et la présence, `queue` réserve au plus une entrée par participant, et `rooms` associe les joueurs à la position, à l’historique et à l’échéance du chronomètre. Les jetons joueurs et organisateurs sont transmis dans l’en-tête `Authorization` et stockés sous forme de condensats SHA-256 côté serveur.

La création d’une partie et le retrait de ses participants de la file sont atomiques. Une vérification transactionnelle garantit qu’un participant est affecté à une seule partie active dans son événement. Pour chaque coup, le serveur vérifie l’identité du joueur, le trait, le numéro de demi-coup et la légalité. Il déduit le temps du camp au trait et calcule le résultat avant de publier un changement. L’échéance est indexée et persistée, ce qui permet de constater l’expiration après un redémarrage. Le classement est dérivé des résultats, avec le barème effectif au début de la partie. Une modification du barème s’applique aux prochaines parties.

Les salons ordinaires réservent la couleur qui a été attribuée tant que le jeton existe dans le navigateur. Une revanche en ligne nécessite l’accord des deux joueurs et crée une nouvelle salle avec les couleurs inversées. La limitation de débit et la diffusion SSE sont locales au processus. Un déploiement distribué demanderait un stockage partagé et une diffusion interprocessus.

## MCTS et expériences

Random échantillonne uniformément les coups légaux. MCTS sélectionne un nœud avec UCT, développe un coup légal inexploré, simule jusqu’à dix demi-coups puis propage le résultat vers la racine. Aux nœuds adverses, l’exploitation est calculée du point de vue de l’adversaire. Le coefficient d’exploration par défaut est √2 et peut être ajusté dans `search`. Les simulations privilégient certaines captures et occupations de relais, puis utilisent une évaluation du matériel et des relais si elles atteignent leur profondeur maximale. Les positions terminales du moteur donnent les récompenses exactes, avec 0,5 pour une partie nulle.

En jeu, les niveaux sont Random, MCTS à 100 et MCTS à 2 000 simulations. Le mode IA contre IA et le laboratoire exposent également le budget de 500. Le worker impose un plafond de cinq secondes par décision en jeu et de 500 ms par décision dans le laboratoire, avec arrêt anticipé si une victoire immédiate est trouvée. Les budgets sont donc des maxima. Les statistiques évaluent les agents dans les conditions de calcul de la machine. Les exports détaillent le nombre réel de simulations, le temps de décision moyen, le nombre moyen de coups légaux par position et la durée de chaque partie. Le laboratoire agrège les moyennes par partie.
