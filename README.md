# EscapeKeyFixed

A [Civilization VII](https://store.steampowered.com/app/1295660/) mod that adds a way to deselect the currently selected unit with Escape, instead of opening the pause menu. When a move destination is being selected, Escape cancels the move mode and returns to the selected unit. In Civilization VI, Escape was used to close submenus, while units were deselected with a left-click on the map. Civilization VII no longer provides a unit deselection action, so this mod maps it to Escape.

As of Civilization VII 1.5.0, the game handles Escape natively in panels, menus, and placement modes. This mod handles unit deselection, cancelling move destination selection, closing the mini-map filter menu, closing the trade route chooser, and closing the leader attributes screen when it is opened directly from the leader portrait.

[Steam Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3700086996)

## The Problem

In the base game, pressing Escape while a unit is selected skips deselection entirely and opens the pause menu. Civilization VI allowed deselecting a unit by left-clicking the map, but Civilization VII no longer provides a way to deselect a unit. This mod maps that missing action to Escape.

## The Solution

The mod uses complementary mechanisms:

- **Window capture listener** — When a unit is selected, the `FocusManager` dispatches the input event on a focused element inside the unit actions panel. Because the event bubbles, `root-game.js` would open the pause menu before the `ContextManager` handlers run. The capture listener intercepts this inner dispatch first.

- **ContextManager handler** — Covers the case where no element has focus and the event reaches the engine input handlers.

- **Shell listener** — The age transition screen shown over the main menu is a separate shell document, so a game-scope script cannot see it. A shell-scope listener swallows Escape when the civilization details are closed, preventing the panel from closing and revealing the main menu.

- **Mini-map filter menu** — The filter menu next to the mini-map (lenses and decorations) is a legacy panel that only reacts to the controller cancel action, not to `keyboard-escape`. The mod closes it through the mini-map's own toggle methods so its internal state stays in sync.

- **Trade route chooser** — The route selector shown for a selected merchant is another legacy panel that only reacts to `cancel`, `sys-menu`, and right-click. The mod calls its `close()` method, which also restores the default lens.

- **Leader attributes screen** — The attributes screen is a legacy panel that only closes on Escape through a window listener. Because `root-game.js` registered its own window listener first, the pause menu opens before the screen can close. This only happens when the screen is opened directly from the attribute button on the leader portrait, in the world view. When the screen is opened from the leader page, the diplomacy view already prevents the pause menu, so native closing works. The mod closes the screen itself before the pause menu can open.

The unit deselection mechanisms use the same guard. Escape only deselects the unit when:

1. the event is a finished `keyboard-escape`;
2. no blocking panel or screen is open (`ContextManager.isEmpty`), so the game's native Escape handling stays in control; passive lens legends such as the settler legend are ignored;
3. the current interface mode is `INTERFACEMODE_UNIT_SELECTED` (deselect the unit) or `INTERFACEMODE_MOVE_TO` (cancel the move destination selection and return to the selected unit);
4. `ContextManager.canOpenPauseMenu()` returns `true`.

When those conditions are met, the mod calls `InterfaceMode.switchToDefault()` to deselect the unit, or `InterfaceMode.switchTo("INTERFACEMODE_UNIT_SELECTED", ...)` to cancel a move destination. It consumes the event so `root-game.js` does not open the pause menu.

### Input handler return values

This is the part that broke with the new game version. `ContextManager` input handlers now return `InputHandlerState.Active` or `InputHandlerState.Handled`, not a boolean. Returning `true` is equivalent to `Handled` (1) and consumes the event, so the old boolean-based handler swallowed every input event that reached it, including camera keys such as WASD.

## Installation

### Steam Workshop (recommended)

Subscribe on the [Steam Workshop page](https://steamcommunity.com/sharedfiles/filedetails/?id=3700086996). The mod will be installed automatically.

### Manual installation

1. Download or clone this repository.
2. Copy (or symlink) the folder into your Civilization VII mods directory:
   - **Windows:** `%USERPROFILE%\My Games\Sid Meier's Civilization VII\Mods\`
   - **Linux:** `~/My Games/Sid Meier's Civilization VII/Mods/`
   - **macOS:** `~/My Games/Sid Meier's Civilization VII/Mods/`
3. Enable **EscapeKeyFixed** in the game's mod menu.

Only the `escape-key-fixed.modinfo` file and the `ui/` directory are required.

## Compatibility

- UI-only mod — does **not** affect saved games.
- Compatible with other mods unless they also override Escape key handling.

## License

[GNU General Public License v3.0 or later](LICENSE)

## Changelog

### v2.0.5

- Fixed: Escape now closes the leader attributes screen when it is opened directly from the attribute button on the leader portrait. Previously, the pause menu opened instead because the game's pause listener ran before the screen's own Escape handler.

### v2.0.4

- Fixed: Escape now closes the mini-map filter menu (lenses and decorations). That panel only handled the controller cancel action, so Escape used to open the pause menu instead.
- Fixed: Escape now closes the trade route chooser shown for a selected merchant. That panel only handled the controller cancel action and right-click, so Escape used to open the pause menu instead.

### v2.0.3

- Fixed: Escape no longer closes the age transition screen and returns to the main menu. Because the in-game transition screen is not registered in the ContextManager or focused, Escape is now replayed on the screen itself so its native handler can close popups, close civilization details, or move back one step. Escape on the age transition loading screen is ignored instead of closing the current panel.
- Fixed: the shell age transition screen (shown over the main menu when a game is resumed during an age transition) now ignores Escape when the civilization details are closed, instead of letting Escape close the panel and reveal the main menu.

### v2.0.2

- Fixed: Escape now cancels the move destination selection and returns to the selected unit.

### v2.0.1

- Fixed: Escape now deselects settlers while the settler lens legend is open.

### v2.0.0

- Fixed: Escape now deselects the current unit on the current game version.
- Fixed: the input handler now returns `InputHandlerState` values instead of booleans, so it no longer swallows unrelated input such as WASD.
- Removed: panel and menu handling. The game now handles Escape natively in menus and panels since 1.5.0.
- Removed: placement-mode parent-screen navigation (also native since 1.5.0).

### v1.1.2

- Fixed: Mini-map sub-panels (map filters, multiplayer chat, yields, etc.) can now be reopened after closing them with Escape. Previously, the toggle state would desynchronize and the panel would open and close immediately on the next click.

### v1.1.1

- Fixed: Escape no longer freezes the game during age transitions, cinematics, diplomacy, or the endgame screen.
- Fixed: Escape now works correctly in the commander promotion panel (was silently broken by an infinite call cycle).

### v1.1.0

- Smart cancel in placement modes: Escape returns to the parent screen (e.g., building placement → city production) instead of going straight to the map.

### v1.0.2

- Fixed: PopupSequencer screens (e.g., unlock notifications) are now closed properly via `askForClose()`, preventing orphaned display requests.

### v1.0.1

- Fixed: Panels open in default mode (e.g., leader attributes) are now closed before the pause menu can open.

### v1.0.0

- Initial release. Escape deselects the current unit or city before opening the pause menu.
