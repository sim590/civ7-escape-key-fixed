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
 * Important : l'API utilise maintenant l'énumération InputHandlerState
 * (Active = 0, Handled = 1) et non plus des booléens. Retourner true
 * consomme donc TOUS les événements, ce qui bloquait notamment les
 * touches de déplacement (WASD).
 */

import { ContextManager } from '/core/ui/context-manager/context-manager.js';
import { InputHandlerState } from '/core/ui/input/input-support.js';
import { InterfaceMode } from '/core/ui/interface-modes/interface-modes.js';
import { ComponentID } from '/core/ui/utilities/utilities-component-id.js';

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

function hasBlockingScreen() {
    if (ContextManager.isEmpty) return false;
    const current = ContextManager.getCurrentTarget();
    const tagName = current?.tagName?.toLowerCase();
    return !PASSIVE_LENS_PANELS.has(tagName);
}

/**
 * Vérifie les gardes communes aux actions d'annulation avec Échap.
 */
function isCancellableEscape(inputEvent) {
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

    // Un panneau ou un écran bloquant est ouvert : le jeu gère Échap
    // nativement, on ne doit pas lui voler l'événement.
    if (hasBlockingScreen()) return false;

    // Pendant une transition d'âge, une cinématique ou une
    // diplomatie, le jeu bloque déjà le menu pause et gère Échap
    // lui-même. On ne doit pas court-circuiter ce comportement.
    if (!ContextManager.canOpenPauseMenu()) return false;

    return true;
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
