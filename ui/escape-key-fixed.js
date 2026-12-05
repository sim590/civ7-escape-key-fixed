/**
 * EscapeKeyFixed — Greffon pour Civilization VII
 * Copyright (C) 2025 simon
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * Ajoute la désélection de l'unité avec Échap : quand une unité est
 * sélectionnée, Échap la désélectionne au lieu d'ouvrir le menu pause.
 * En mode de sélection de destination de mouvement, Échap annule le
 * mode et retourne à l'unité sélectionnée. Dans Civilization VI, Échap
 * servait à fermer les sous-menus et la désélection se faisait par un
 * clic gauche sur la carte. Civilization VII n'offre plus cette action,
 * donc le greffon l'associe à Échap.
 *
 * Depuis Civilization VII 1.5.0, le jeu gère lui-même Échap dans les
 * panneaux, les menus et les modes de placement. Le greffon ne
 * s'occupe donc plus que de la désélection d'unité et de l'annulation
 * du mode de sélection de destination.
 *
 * Deux mécanismes sont nécessaires :
 *
 * A) Un écouteur en phase de capture sur window. Quand une unité est
 *    sélectionnée, le FocusManager place le focus sur un bouton du
 *    panneau d'actions de l'unité et distribue l'événement sur cet
 *    élément. L'événement remonte ensuite jusqu'à window, où
 *    root-game.js ouvre le menu pause AVANT que les gestionnaires du
 *    ContextManager soient atteints. L'écouteur capture intercepte
 *    donc cette distribution interne avant root-game.
 *
 * B) Un gestionnaire enregistré dans le ContextManager, qui couvre
 *    le cas où aucun élément n'a le focus (pas de distribution DOM
 *    interne).
 *
 * Dans les deux cas, on n'agit que si :
 *  - l'action est keyboard-escape terminée ;
 *  - l'événement n'a pas déjà été consommé ;
 *  - aucun panneau ou écran bloquant n'est ouvert (le jeu gère Échap
 *    nativement dans les menus ; les légendes de lentille passives
 *    comme celle du colon sont ignorées) ;
 *  - le mode courant est INTERFACEMODE_UNIT_SELECTED (désélection)
 *    ou INTERFACEMODE_MOVE_TO (retour à l'unité sélectionnée) ;
 *  - le jeu autorise l'ouverture du menu pause (pas de transition
 *    d'âge, cinématique, diplomatie, etc.).
 *
 * L'écran de transition d'âge (ui-next) gère Échap pour reculer dans
 * son flux. Le mode d'interface peut encore être UNIT_SELECTED à ce
 * moment-là, donc le greffon doit explicitement laisser Échap à cet
 * écran pendant la vue AgeTransition. Sinon, switchToDefault() ferme
 * tout l'écran de transition et ramène au menu principal. L'écran de
 * chargement de la transition, lui, n'a aucun gestionnaire
 * d'annulation : Échap y est avalé pour éviter qu'il ferme le panneau
 * courant.
 *
 * Le menu de filtres de la mini-carte (« Filtres ») est le panneau
 * hérité lens-panel. Il ne gère que l'action manette « cancel », pas
 * « keyboard-escape ». Sans cas particulier, Échap ouvrirait le menu
 * pause au lieu de fermer les filtres. Le greffon délègue donc la
 * fermeture à PanelMiniMap.closeSubpanels() pour passer par ses
 * bascules et garder leur état synchronisé.
 *
 * Le sélecteur de route commerciale (lentille du marchand) est aussi
 * un panneau hérité : il ne gère que « cancel », « sys-menu » et le
 * clic droit. Échap y ouvrirait le menu pause ; le greffon appelle son
 * close(), qui rétablit la lentille par défaut.
 *
 * L'écran d'attributs de dirigeant (screen-attribute-trees) est un autre
 * panneau hérité : il ne ferme Échap que par un écouteur window. Or
 * root-game.js a enregistré son propre écouteur window avant lui, donc
 * quand le menu pause peut s'ouvrir, root-game ouvre le menu pause avant
 * que l'écran ait la chance de se fermer. C'est le cas lorsque l'écran
 * est ouvert directement avec le bouton d'attributs du portrait du
 * dirigeant, dans la vue monde. Ouvert depuis la page du dirigeant, la
 * vue Diplomacy rend canOpenPauseMenu() faux et la fermeture native
 * fonctionne. Le greffon ferme donc lui-même cet écran.
 *
 * Important : l'API utilise maintenant l'énumération InputHandlerState
 * (Active = 0, Handled = 1) et non plus des booléens. Retourner true
 * consomme donc TOUS les événements, ce qui bloquait notamment les
 * touches de déplacement (WASD).
 */

import { ContextManager } from '/core/ui/context-manager/context-manager.js';
import { InputEngineEvent, InputHandlerState } from '/core/ui/input/input-support.js';
import { InterfaceMode } from '/core/ui/interface-modes/interface-modes.js';
import { ComponentID } from '/core/ui/utilities/utilities-component-id.js';
import ViewManager from '/core/ui/views/view-manager.js';

/**
 * Vérifie si l'événement est un keyboard-escape terminé.
 */
function isKeyboardEscape(inputEvent) {
    return inputEvent.detail.name === "keyboard-escape" &&
        inputEvent.detail.status === InputActionStatuses.FINISH;
}

// La lentille du colon pousse "panel-settler-legend" dans le
// ContextManager. C'est un overlay passif, pas un menu : son propre
// gestionnaire d'Échap laisse justement passer l'événement quand une
// unité est sélectionnée au clavier/souris. On doit donc pouvoir
// désélectionner l'unité même si ce panneau est la cible courante.
const PASSIVE_LENS_PANELS = new Set(["panel-settler-legend"]);

// Le menu de filtres de la mini-carte (lentilles et décorations) est
// un panneau hérité. Il écoute « cancel » et « sys-menu » au niveau de
// PanelMiniMap, mais pas « keyboard-escape ».
const MINIMAP_FILTER_PANEL_TAG = "lens-panel";

// Le sélecteur de route commerciale est aussi un panneau hérité qui
// écoute « cancel », « sys-menu » et le clic droit, mais pas
// « keyboard-escape ».
const TRADE_ROUTE_CHOOSER_TAG = "trade-route-chooser";

// L'écran d'attributs de dirigeant est un panneau hérité qui ne ferme
// Échap que par un écouteur window. Comme root-game.js a enregistré son
// écouteur window avant lui, le menu pause s'ouvre en premier lorsque
// canOpenPauseMenu() est vrai (écran ouvert directement depuis le
// portrait du dirigeant, hors vue Diplomacy).
const ATTRIBUTE_TREES_SCREEN_TAG = "screen-attribute-trees";

// Le menu pause est une vue, pas un écran du ContextManager. L'écran
// d'attributs peut rester dans la pile derrière lui ; Échap doit alors
// fermer le menu pause, pas l'écran caché.
const PAUSE_MENU_VIEW = "PauseMenu";

// La pile du ContextManager peut contenir des overlays passifs
// (légendes de lentille) au-dessus du panneau actif. On les ignore
// pour trouver le premier écran réellement actif.
function getTopmostScreen() {
    for (const screen of ContextManager.screens ?? []) {
        if (!PASSIVE_LENS_PANELS.has(screen?.tagName?.toLowerCase())) {
            return screen;
        }
    }
    return null;
}

function hasBlockingScreen() {
    if (ContextManager.isEmpty) return false;
    return getTopmostScreen() != null;
}

// Pendant une transition d'âge, l'écran de sélection de civilisation
// (ui-next) gère Échap lui-même : il ferme le popup, ferme les détails
// ou revient à l'écran précédent du flux. Si le mod appelait
// switchToDefault() ici, il fermerait tout l'écran de transition et le
// joueur retomberait sur le menu principal. On laisse donc le jeu
// gérer Échap tant que la transition d'âge est active.
const AGE_TRANSITION_VIEW = "AgeTransition";
const AGE_TRANSITION_SCREEN_SELECTOR = '[data-name="age-transition-screen"]';
const AGE_TRANSITION_LOAD_SCREEN_SELECTOR = '[data-name="age-transition-load-screen"]';
const REPLAYED_ESCAPE = Symbol("EscapeKeyFixedReplayedEscape");

function isAgeTransitionActive() {
    return InterfaceMode.isInInterfaceMode("INTERFACEMODE_AGE_TRANSITION") ||
        ViewManager.current?.getName?.() === AGE_TRANSITION_VIEW;
}

function getAgeTransitionScreen() {
    return document.querySelector(AGE_TRANSITION_SCREEN_SELECTOR);
}

// L'écran de transition d'âge n'est ni dans le ContextManager ni sous le
// focus : Échap arrive directement sur window. On renvoie donc l'événement
// sur le panneau de l'écran pour que son propre gestionnaire fasse
// « précédent » (fermer le popup, fermer les détails, reculer d'une étape).
function replayEscapeOnAgeTransitionScreen(inputEvent, screen) {
    const replay = new InputEngineEvent(
        inputEvent.detail.name,
        inputEvent.detail.status,
        inputEvent.detail.x ?? 0,
        inputEvent.detail.y ?? 0,
        false,
        false);
    replay[REPLAYED_ESCAPE] = true;
    screen.dispatchEvent(replay);
}

// L'écran de chargement de la transition d'âge n'a pas de gestionnaire
// d'annulation : Échap y fermerait le panneau courant, donc l'écran de
// transition, et ramènerait au menu principal. On avale l'événement.
function isAgeTransitionLoadingEscape(inputEvent) {
    return isKeyboardEscape(inputEvent) &&
        !inputEvent.defaultPrevented &&
        isAgeTransitionActive() &&
        document.querySelector(AGE_TRANSITION_LOAD_SCREEN_SELECTOR) != null;
}

/**
 * Vérifie les gardes communes à toute action d'annulation avec Échap.
 */
function isEscapeAllowed(inputEvent) {
    if (!isKeyboardEscape(inputEvent)) return false;

    // Un autre gestionnaire (p. ex. une infobulle verrouillée) a déjà
    // consommé l'événement : on ne s'en mêle pas.
    if (inputEvent.defaultPrevented) return false;

    // Un champ de texte a le focus : Échap doit annuler l'édition en
    // cours, pas désélectionner l'unité.
    const activeElement = document.activeElement;
    if (activeElement instanceof HTMLInputElement || activeElement instanceof HTMLTextAreaElement) {
        return false;
    }

    // Transition d'âge : le jeu gère la navigation dans son écran.
    if (isAgeTransitionActive()) return false;

    // Pendant une transition d'âge, une cinématique ou une
    // diplomatie, le jeu bloque déjà le menu pause et gère Échap
    // lui-même. On ne doit pas court-circuiter ce comportement.
    if (!ContextManager.canOpenPauseMenu()) return false;

    return true;
}

/**
 * Vérifie les gardes communes aux actions d'annulation avec Échap.
 */
function isCancellableEscape(inputEvent) {
    if (!isEscapeAllowed(inputEvent)) return false;

    // Un panneau ou un écran bloquant est ouvert : le jeu gère Échap
    // nativement, on ne doit pas lui voler l'événement.
    if (hasBlockingScreen()) return false;

    return true;
}

function getMinimapFiltersPanel() {
    const current = getTopmostScreen();
    if (current?.tagName?.toLowerCase() !== MINIMAP_FILTER_PANEL_TAG) return null;
    const miniMap = current.closest?.("panel-mini-map");
    if (typeof miniMap?.component?.closeSubpanels !== "function") return null;
    return miniMap;
}

function shouldCloseMinimapFilters(inputEvent) {
    return isEscapeAllowed(inputEvent) && getMinimapFiltersPanel() != null;
}

// On délègue à closeSubpanels() plutôt qu'à panel.close() pour passer
// par les bascules de la mini-carte et garder lensPanelState synchronisé.
function closeMinimapFilters() {
    getMinimapFiltersPanel()?.component.closeSubpanels();
}

function getTradeRouteChooser() {
    const current = getTopmostScreen();
    if (current?.tagName?.toLowerCase() !== TRADE_ROUTE_CHOOSER_TAG) return null;
    if (typeof current.component?.close !== "function") return null;
    return current;
}

function shouldCloseTradeRouteChooser(inputEvent) {
    return isEscapeAllowed(inputEvent) && getTradeRouteChooser() != null;
}

// close() est le chemin utilisé par l'action manette « cancel » ; il
// rétablit aussi la lentille par défaut.
function closeTradeRouteChooser() {
    getTradeRouteChooser()?.component.close();
}

function getAttributeTreesScreen() {
    const current = getTopmostScreen();
    if (current?.tagName?.toLowerCase() !== ATTRIBUTE_TREES_SCREEN_TAG) return null;
    if (typeof current.component?.close !== "function") return null;
    return current;
}

function isPauseMenuActive() {
    return ViewManager.current?.getName?.() === PAUSE_MENU_VIEW;
}

function shouldCloseAttributeTrees(inputEvent) {
    return isEscapeAllowed(inputEvent) && !isPauseMenuActive() && getAttributeTreesScreen() != null;
}

// close() est le chemin utilisé par l'écouteur window natif de l'écran ;
// il réinitialise aussi l'attribut actif et envoie la requête
// CONSIDER_ASSIGN_ATTRIBUTE.
function closeAttributeTrees() {
    getAttributeTreesScreen()?.component.close();
}

/**
 * En mode de sélection de destination, Échap annule le mode et
 * retourne à l'unité sélectionnée.
 */
function shouldCancelMoveTo(inputEvent) {
    return isCancellableEscape(inputEvent) &&
        InterfaceMode.isInInterfaceMode("INTERFACEMODE_MOVE_TO");
}

/**
 * En mode sélection d'unité, Échap désélectionne l'unité.
 */
function shouldDeselectUnit(inputEvent) {
    return isCancellableEscape(inputEvent) &&
        InterfaceMode.isInInterfaceMode("INTERFACEMODE_UNIT_SELECTED");
}

function cancelMoveTo() {
    const unitID = UI.Player.getHeadSelectedUnit();
    if (ComponentID.isValid(unitID)) {
        InterfaceMode.switchTo("INTERFACEMODE_UNIT_SELECTED", { UnitID: unitID });
    } else {
        InterfaceMode.switchToDefault();
    }
}

function deselectUnit() {
    InterfaceMode.switchToDefault();
}

// Solution A : distribution interne par le FocusManager. target ===
// window signifie que l'événement a déjà traversé les gestionnaires
// du ContextManager ; on laisse alors le jeu faire.
window.addEventListener("engine-input", (inputEvent) => {
    if (inputEvent[REPLAYED_ESCAPE]) return;

    // L'écran de chargement de la transition n'a pas de gestionnaire
    // d'annulation : Échap fermerait le panneau courant.
    if (isAgeTransitionLoadingEscape(inputEvent)) {
        inputEvent.stopImmediatePropagation();
        inputEvent.preventDefault();
        return;
    }

    // L'écran de transition d'âge n'est ni dans le ContextManager ni sous
    // le focus : Échap arrive directement sur window. On le renvoie sur le
    // panneau pour que son gestionnaire fasse « précédent ».
    if (isKeyboardEscape(inputEvent) && !inputEvent.defaultPrevented) {
        const screen = getAgeTransitionScreen();
        const target = inputEvent.target;
        const targetIsNode = typeof target?.nodeType === "number";
        const targetInScreen = target === screen || (targetIsNode && screen?.contains(target));
        if (screen && !targetInScreen) {
            inputEvent.stopImmediatePropagation();
            inputEvent.preventDefault();
            replayEscapeOnAgeTransitionScreen(inputEvent, screen);
            return;
        }
    }

    // Le menu de filtres de la mini-carte ne gère pas Échap nativement :
    // on le ferme via la mini-carte, puis on consomme l'événement.
    if (shouldCloseMinimapFilters(inputEvent)) {
        inputEvent.stopImmediatePropagation();
        inputEvent.preventDefault();
        closeMinimapFilters();
        return;
    }

    // Le sélecteur de route commerciale ne gère pas Échap nativement :
    // on le ferme, puis on consomme l'événement.
    if (shouldCloseTradeRouteChooser(inputEvent)) {
        inputEvent.stopImmediatePropagation();
        inputEvent.preventDefault();
        closeTradeRouteChooser();
        return;
    }

    // L'écran d'attributs de dirigeant se ferme normalement via son
    // écouteur window, mais root-game.js passe avant lui et ouvre le menu
    // pause quand c'est permis. On le ferme avant que root-game ne voie
    // l'événement.
    if (shouldCloseAttributeTrees(inputEvent)) {
        inputEvent.stopImmediatePropagation();
        inputEvent.preventDefault();
        closeAttributeTrees();
        return;
    }

    if (inputEvent.target === window) return;
    if (shouldCancelMoveTo(inputEvent)) {
        inputEvent.stopImmediatePropagation();
        inputEvent.preventDefault();
        cancelMoveTo();
        return;
    }
    if (!shouldDeselectUnit(inputEvent)) return;
    inputEvent.stopImmediatePropagation();
    inputEvent.preventDefault();
    deselectUnit();
}, true);

// Solution B : aucun élément focusé, l'événement atteint les
// gestionnaires du ContextManager.
ContextManager.registerEngineInputHandler({
    handleInput(inputEvent) {
        if (isAgeTransitionLoadingEscape(inputEvent)) {
            return InputHandlerState.Handled;
        }
        if (shouldCloseMinimapFilters(inputEvent)) {
            closeMinimapFilters();
            return InputHandlerState.Handled;
        }
        if (shouldCloseTradeRouteChooser(inputEvent)) {
            closeTradeRouteChooser();
            return InputHandlerState.Handled;
        }
        if (shouldCloseAttributeTrees(inputEvent)) {
            closeAttributeTrees();
            return InputHandlerState.Handled;
        }
        if (shouldCancelMoveTo(inputEvent)) {
            cancelMoveTo();
            return InputHandlerState.Handled;
        }
        if (!shouldDeselectUnit(inputEvent)) {
            return InputHandlerState.Active;
        }
        deselectUnit();
        return InputHandlerState.Handled;
    },
    handleNavigation() {
        return InputHandlerState.Active;
    }
});
