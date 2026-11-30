/**
 * EscapeKeyFixed — partie shell (frontend)
 * Copyright (C) 2025 simon
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * Le shell est un document séparé du jeu : un script chargé avec
 * scope="game" n'y existe pas. La transition d'âge en solo y affiche le
 * panneau "age-transition-civ-select" par-dessus le menu principal
 * (main-menu.js pousse ce panneau quand Modding.getTransitionInProgress()
 * vaut TransitionType.Age).
 *
 * Ce panneau ne consomme Échap que lorsque le panneau de détails d'une
 * civilisation est ouvert (age-transition-civ-select.js, onEngineInput).
 * Hors détails, l'événement continue et peut fermer le panneau, ce qui
 * révèle le menu principal en dessous.
 *
 * On avale donc Échap quand ce panneau est la cible courante et que les
 * détails ne sont pas ouverts. Quand les détails sont ouverts, on laisse
 * le panneau les fermer lui-même : c'est l'étape précédente du flux.
 * Les autres panneaux (mementos, menu principal, etc.) ne sont pas
 * touchés.
 */

import { ContextManager } from '/core/ui/context-manager/context-manager.js';

const AGE_TRANSITION_PANEL = "age-transition-civ-select";

function isFinishedKeyboardEscape(inputEvent) {
    return inputEvent.detail.name === "keyboard-escape" &&
        inputEvent.detail.status === InputActionStatuses.FINISH;
}

window.addEventListener("engine-input", (inputEvent) => {
    if (!isFinishedKeyboardEscape(inputEvent)) return;
    if (inputEvent.defaultPrevented) return;

    // Le panneau des mementos est empilé par-dessus : c'est lui qui doit
    // recevoir Échap pour se fermer et revenir à la sélection de civ.
    const target = ContextManager.getCurrentTarget();
    if (target?.tagName?.toLowerCase() !== AGE_TRANSITION_PANEL) return;

    // Détails ouverts : le panneau du jeu les ferme lui-même.
    if (target.component?.isInDetails) return;

    inputEvent.preventDefault();
    inputEvent.stopImmediatePropagation();
}, true);
