# Règles de Confluence Chess

Le diagramme du descriptif Word fixe le placement initial. Les colonnes vont de **a** à **l** et les rangées de **1** à **8**. Les Blancs jouent en premier. Sur les rangées 1 et 8, de gauche à droite, se trouvent tour, cavalier, faucon, fou, archer, dame, roi, archer, fou, faucon, cavalier, tour. Les pions occupent les rangées 2 et 7.

Les pièces classiques suivent leurs déplacements habituels. Un pion peut avancer de deux cases depuis sa rangée de départ si le chemin est libre. Il capture en diagonale et devient automatiquement une dame sur la dernière rangée. Le roque et la prise en passant sont désactivés. Un coup doit laisser le roi de son camp hors d’échec. La partie se termine avant la capture d’un roi.

| Pièce | Déplacement et capture |
| --- | --- |
| Faucon | Une case en diagonale ou exactement deux cases sur un axe horizontal ou vertical, par-dessus une éventuelle pièce intermédiaire |
| Archer | Une ou deux cases en diagonale. À deux cases, la case intermédiaire doit être libre |

## Relais

Pour gagner, le même camp doit occuper **f4** et **g5** avec deux pièces hors roi, chacune défendue par une autre pièce alliée. La défense utilise les géométries de capture, blocages compris. Comme pour la définition d’une case attaquée aux échecs, une pièce clouée compte dans la carte de contrôle. Les deux occupants peuvent se défendre mutuellement, et le roi peut défendre depuis une autre case.

Le moteur vérifie la condition après chaque demi-coup. À la fin du tour du camp qui contrôle les deux relais, sa progression augmente d’un cran. Elle repart de zéro dès que le contrôle est rompu, même si le camp peut le rétablir à son prochain tour. Le second cran donne la victoire. Le contrôle est inchangé si l’adversaire attaque un relais sans briser l’occupation ou la défense.

## Fin de partie

Sur un même coup, l’ordre de priorité est le mat, puis la victoire par relais, puis le pat, puis la limite de 160 demi-coups. Le pat et la limite donnent une partie nulle. L’abandon ou l’expiration du temps donne la victoire à l’autre camp. Un éventuel déficit de matériel ne change pas la règle de chronomètre. Dans les expériences et les sessions où la victoire par relais est désactivée, le mat reste la condition de victoire sur l’échiquier.
