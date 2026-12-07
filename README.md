# Electrik

<p align="center"><img src="static/icon.png" width="96" alt="Electrik"></p>

<p align="center">
  <a href="https://github.com/Coolbreeze88/electrik/releases/latest"><img src="https://img.shields.io/github/v/release/Coolbreeze88/electrik?label=t%C3%A9l%C3%A9charger" alt="Dernière version"></a>
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078d4" alt="Windows 10 et 11">
  <img src="https://img.shields.io/badge/langues-FR%20%7C%20NL%20%7C%20EN-1565c0" alt="Français, néerlandais et anglais">
</p>

> **English** — Electrik is a Windows app for Belgian electricians. It produces the electrical file required by the RGIE/AREI: single-line diagrams, position plans (drawn in the app or imported from PDF, image or DXF), bill of materials, panel labels and measurement sheet, with automatic numbering and built-in rule checks. Single- and three-phase networks, solar PV, EV chargers and heat pumps are supported. Interface in English, French and Dutch. Published by Micro-Concepts SRL (Belgium). Lifetime licence for 2 PCs, 14-day free trial.

![Schéma unifilaire généré à partir du tableau décrit à gauche](docs/unifilaire.png)

Logiciel pour Windows qui produit le dossier électrique d'une habitation (RGIE/AREI, Belgique) : **schémas unifilaires**, **plans de position**, liste de matériel, étiquettes du tableau et fiche de mesures. Interface en français, néerlandais et anglais.

**199 € HTVA la licence à vie** pour 2 PC, mises à jour incluses pendant 1 an, **essai gratuit de 14 jours**.

On décrit le tableau dans le panneau de gauche (différentiels, circuits, points) et le schéma se dessine tout seul.

**Schéma unifilaire**
- numérotation automatique des circuits (A, B, …) et des points (A1, A2, …) ;
- **circuits types** en un clic (éclairage, prises, cuisine, taque, four, lave-linge, borne VE, PV, pompe à chaleur…), adaptés au réseau ; duplication et réordonnancement des circuits ;
- **monophasé et triphasé** : réseaux 2 × 230 V, 3 × 230 V et 3N × 400 V, phase et pôles par circuit (1P+N, 2P, 3P, 4P), répartition prévue par phase et alerte de déséquilibre ;
- **tableaux divisionnaires** alimentés depuis un circuit du tableau principal, chacun sur sa feuille ;
- environ 45 symboles : prises, éclairage, commandes, appareils, **photovoltaïque, onduleur, batterie, borne VE, pompe à chaleur**….

**Plans de position**
- import d'un plan **PDF, PNG, JPG ou DXF** (AutoCAD), ou **dessin dans l'application** : plan vierge à l'échelle 1:100, murs, pièces, portes, fenêtres, escaliers, cotes, textes ; déplacement, gomme, annulation (Ctrl+Z) ;
- **zoom** (molette) et déplacement de la vue (bouton du milieu ou Espace + glisser) ;
- report de chaque point d'un clic : le logiciel enchaîne sur le point suivant et liste ceux qui restent à placer ; points déplaçables par glisser-déposer ;
- **liaisons de commande** interrupteur → points lumineux ;
- **échelle** d'un plan importé (deux clics sur une distance connue) et position du **tableau** : Electrik en déduit la **longueur des câbles** et la **chute de tension**.

![Plan de position dessiné dans l'application, avec les points reportés](docs/plan.png)

**Dossier**
- feuilles A4 paysage avec cadre à repères et **cartouche** (logo et coordonnées de l'installateur, adresse, propriétaire, organisme de contrôle, date et signature, folio) ;
- **liste de matériel** exportable vers Excel (CSV) : différentiels, disjoncteurs, câbles, points, modules DIN ;
- **étiquettes du tableau** à imprimer (18 mm par module) ;
- **fiche de mesures** : prise de terre, isolement, continuité, essai de chaque différentiel ;
- **pièces** par point : liste par pièce et contrôle du 30 mA en salle de bain ;
- vérifications : calibre et section, conducteurs en triphasé, 8 points de prises maximum, 30 mA pour salles de bain et lave-linge / sèche-linge / lave-vaisselle, onduleur sur circuit dédié, chute de tension, mesures hors limites, points non reportés ;
- **aide RGIE** intégrée ;
- enregistrement des projets (`.elk`, du JSON qui contient aussi les plans), **sauvegarde automatique** et récupération après un plantage, export PDF de toutes les feuilles.

**Simulation de schémas de commande**
- page « Simulation » : on pose les appareils, on tire les fils et on manœuvre les commandes ; le montage réagit en direct (fils colorés selon la phase, relais qui collent, moteurs qui tournent), pour tester le câblage d'une installation industrielle avant de la réaliser ;
- réseaux monophasé 230 V, bipolaire 2 × 230 V, triphasés 3 × 230 V, 3 × 400 V et 3N × 400 V, avec ou sans terre, à mettre sous tension ou à couper ; source continue 12 / 24 / 48 V, transformateurs 230 ou 400 V → 12 / 24 / 48 / 230 V, alimentation 230 V~ → 24 V⎓ ;
- disjoncteurs 1P, 1P+N, 2P, 3P, 3P+N et 4P, interrupteur différentiel 2P / 4P 30 ou 300 mA, fusible, relais thermique, disjoncteur moteur, interrupteur-sectionneur, arrêt d'urgence ; contacts auxiliaires de disjoncteur (retour d'état) ;
- interrupteur, va-et-vient, permutateur, boutons-poussoirs, capteurs (flotteur, thermostat, pressostat, fin de course, détecteur) ;
- relais, contacteur, télérupteur, temporisés travail et repos, minuterie ; bobines de 12 à 400 V en alternatif, continu ou universel ; contacts séparés de leur bobine (représentation éclatée) et barres d'alimentation pour dessiner en échelle ;
- entrées et sorties d'automate (contrôle du câblage des E/S, sortie forcée à la main), relais statique ;
- lampes et voyants, sonnerie, résistance chauffante, électrovanne, moteurs monophasé et triphasé (sens de rotation), prise de terre, bornes et renvois de potentiel ; voltmètre et ampèremètre ;
- défauts détectés : court-circuit (le disjoncteur déclenche, le fusible fond), défaut d'isolement (le différentiel déclenche, ou masse sous tension sans différentiel ou sans terre), surtension ou courant alternatif sur une bobine continue (elle grille ou vibre), phase manquante, sources reliées, montage qui oscille ;
- zoom, déplacement de la vue et plein écran ; schéma enregistrable à part (.elksim) et export PDF en A4 paysage avec cartouche.

![Liste de matériel, longueurs de câble et chutes de tension](docs/materiel.png)

> Les vérifications et les calculs sont indicatifs. Electrik ne remplace ni le RGIE ni le contrôle par un organisme agréé.

## Installer

- **Microsoft Store** (recommandé, en cours de publication) : rechercher « Electrik » dans le Store. Mises à jour automatiques par le Store.
- **winget** : `winget install Coolbreeze88.Electrik`
- **Installateur** : télécharger `Electrik-Setup-x.y.z.exe` dans les [Releases](https://github.com/Coolbreeze88/electrik/releases). Il n'est pas signé : au premier lancement, Windows affiche « Windows a protégé votre ordinateur » ; cliquer sur **Informations complémentaires** puis **Exécuter quand même**.

Aucune installation ne demande de droits administrateur. [Confidentialité](PRIVACY.md) : aucune donnée de vos projets n'est envoyée.

## Licence

**199 € HTVA la licence à vie**, utilisable sur 2 PC, mises à jour incluses pendant 1 an. Chaque installation commence par un **essai gratuit de 14 jours**, sans carte bancaire ; la clé s'entre ensuite dans l'application (badge « Essai » en haut de la fenêtre). Voir le [contrat de licence](LICENSE).

Ce dépôt sert à télécharger Electrik et à recevoir les mises à jour automatiques. Le code source n'est plus public ; les versions 0.1.0 à 0.2.2, publiées sous GPL-3.0, restent disponibles dans l'historique de ce dépôt et restent sous cette licence.
