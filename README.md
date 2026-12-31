# Confluence Chess — Hackathon Edition

Un jeu d’échecs sur 12 × 8 avec deux nouvelles pièces et deux façons de gagner. Retrouvez la disposition de départ, les déplacements et les conventions dans [GAME_RULES.md](GAME_RULES.md).

## Organisation du projet

| Dossier | Contenu |
| --- | --- |
| `public/` | Application web, moteur de jeu et agents IA utilisés par l’application. |
| `server/` | Serveur HTTP, persistance SQLite et migrations. |
| `scripts/` | Simulations en ligne de commande. |
| `test/` | Tests du moteur, du serveur et du navigateur. |
| [`docs/`](docs/README.md) | Rapport final, cahier des charges, notebooks de conception et d’IA, archives des sources et des expériences. |

Les documents et archives de recherche sont conservés séparément du code de l’application. Consultez [l’index documentaire](docs/README.md) pour retrouver chaque fichier.

## Démarrer

Avec Node.js **22.13 ou supérieur**, ouvrez un terminal dans le dossier du projet.

```sh
npm start
```

Ouvrez [Confluence Chess](http://localhost:3000). Le projet utilise uniquement les bibliothèques fournies par Node.js et le navigateur. `npm run dev` redémarre le serveur lors des modifications de ses modules. Le serveur crée le fichier `data/confluence.sqlite` et applique les migrations au premier démarrage.

| Besoin | Où le trouver |
| --- | --- |
| Jouer à deux, contre l’IA, ou regarder deux IA jouer | Accueil ou menu **Nouvelle partie** |
| Régler un duel IA contre IA | **Vitesse de jeu** avant la partie, puis **Vitesse** au-dessus de l’échiquier. Par défaut, un coup s’affiche toutes les trois secondes lorsque le calcul est terminé. |
| Retrouver ou rejouer une partie terminée | **Historique** en haut de page. Les cent dernières parties sont conservées dans le navigateur utilisé, hors tutoriel. |
| Apprendre les deux nouvelles pièces et la victoire par relais | **Tutoriel** au-dessus de l’échiquier |
| Inviter un joueur à distance | **Créer une partie**, puis **Lien et QR code** |
| Organiser un tournoi | **Événements**, puis **Créer un événement** |
| Projeter le classement et les résultats | **Écran public** depuis la page de l’événement |
| Comparer les agents et exporter les mesures | **Laboratoire IA** en bas de page |

Le mode à deux sur le même appareil, le tutoriel, l’IA et le laboratoire s’exécutent dans le navigateur. Ils fonctionnent aussi lorsque `public/` est servi par un hôte statique configuré pour renvoyer `index.html` sur `/regles` et `/laboratoire`. Les invitations, le matchmaking et les classements utilisent le serveur Node.

## Lancer un événement

1. Créez l’événement et sa première session. Les valeurs initiales sont de cinq minutes par joueur et 3, 1 ou 0 point selon le résultat.
2. Ouvrez **Écran public** et affichez le QR code. Faites-le depuis l’adresse que les participants pourront ouvrir. Sur un même Wi-Fi, utilisez l’adresse IP locale de l’hôte à la place de `localhost`, si le réseau et le pare-feu autorisent l’accès au port.
3. Chaque joueur choisit un pseudonyme et lance la recherche d’un adversaire dans une session. Le système affecte une seule partie active par participant et attribue les couleurs au hasard.
4. Copiez la **Clé de sauvegarde** dans un emplacement privé si vous devez administrer l’événement depuis un autre navigateur. La fermeture d’une session arrête son matchmaking. Ses parties en cours peuvent se terminer et compter dans le classement.

### Reconnexion

Les places et le pseudonyme sont conservés dans le navigateur. Après une actualisation, rouvrez la même invitation ou revenez à l’événement pour reprendre une partie. Le chronomètre d’une partie en ligne continue pendant une déconnexion. Si une salle privée est créée sans limite de temps, les places restent réservées jusqu’à l’abandon ou jusqu’à la fin sur l’échiquier. La file d’attente retire les participants après 60 secondes sans signal de présence. Les liens et QR codes d’invitation donnent accès à la vue publique de la partie. Un jeton distinct permet de jouer les coups de son camp.

## Tests et simulations

```sh
npm test
npm run test:e2e
npm run simulate -- random mcts100 2 --compare-relays
```

`npm test` couvre le moteur, l’IA, les QR codes, les API, les migrations, le temps réel et le classement. Le test navigateur utilise un Chromium installé sur la machine. Si nécessaire, définissez `CHROMIUM_PATH` avec le chemin de Chrome, Edge ou Chromium. Réglez `CONFLUENCE_SCREENSHOTS=1` pour enregistrer des captures dans `test-results/`.

La simulation alterne les couleurs par défaut. Les agents disponibles sont `random`, `mcts100`, `mcts500` et `mcts2000`. Utilisez `--fixed-colors` pour fixer les couleurs. La sortie JSON indique notamment le nombre de simulations réellement réalisées. Le laboratoire permet aussi d’exporter les résultats en CSV.

## Docker et déploiement

```sh
docker compose up --build -d
docker compose logs -f chess
```

Compose expose le port 3000 et conserve SQLite dans `chess-data`. Copiez `.env.example` vers `.env` pour personnaliser le port, l’URL publique et la clé de création organisateur. Utilisez un reverse proxy HTTPS sur un serveur public et configurez `PUBLIC_ORIGIN` avec son origine exacte. Transmettez l’en-tête `Host`, désactivez la mise en mémoire tampon pour les routes `/watch` et laissez les connexions SSE ouvertes au moins 30 secondes. Activez `TRUST_PROXY=1` uniquement si le serveur est accessible exclusivement via un proxy de confiance qui remplace `X-Forwarded-For` par l’adresse client.

`PUBLIC_ORIGIN` génère les invitations et QR codes avec la bonne adresse, même si l’organisateur utilise le jeu sur `localhost`. Si votre proxy ne transporte pas les événements SSE, utilisez `ROOM_SYNC=poll`. Les coups se synchronisent alors par requêtes toutes les 1,8 secondes environ. Cette configuration fonctionne avec un [tunnel de démonstration Cloudflare](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/), dont l’adresse change à chaque relance. Le dépôt GitHub héberge le code. Le serveur Node doit être joignable séparément pour assurer le multijoueur.

Utilisez une seule instance de l’application avec un volume persistant. Pour une sauvegarde, utilisez l’outil de sauvegarde SQLite ou arrêtez le conteneur avant de copier le fichier de données. Les QR codes embarqués prennent en charge les URL jusqu’à 134 octets. Le lien copiable reste disponible au-delà.

Consultez [ARCHITECTURE.md](ARCHITECTURE.md) pour la structure du projet, les choix techniques et les paramètres de MCTS.
