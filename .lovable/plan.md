# Fix what the four checks found

I used the app with the keyboard only, with reduced motion, in light mode, and at the Essential and Omni levels, on desktop and phone sizes. Reduced motion passed. The other three found problems, listed below with the fix for each.

## What passed

- Reduced motion: the orb holds still and nothing animates, both when the device asks for it and when "Reduced" is chosen in Settings. Chat and every screen keep working.
- Every control can be reached with Tab, the "Skip to content" link works, and menus return focus to the button that opened them.
- Omni: no upgrade prompts anywhere, every feature opens, a second business can be added.
- Essential: business workspace, automation builder, advanced memory categories, Pro and Omni capabilities and the three-routine limit are all locked with a calm upgrade prompt. No screen overflows on a phone.

## Problems found and fixes

### Keyboard

1. **The message box shows no focus outline.** Add a visible outline to the whole message box when the cursor is in it.
2. **Focus is lost after closing a panel.** Closing the Demonstration panel, the upgrade window or the phone menu with Escape drops focus to the top of the page. Return focus to the button that opened it.
3. **Focus is lost between onboarding steps.** After Continue, focus lands nowhere or on a random control. Move focus to the new step's heading each time, and let Enter in the name and email fields continue.
4. **Tabs and choice groups ignore arrow keys.** The tab strips (Actions, Brain, Connections) and choice cards (personality, autonomy, plan picker) announce themselves as tabs and radio buttons but only respond to Tab. Add Left/Right/Up/Down, Home and End, with one Tab stop per group.
5. **Plan and business buttons are announced wrongly.** "Upgrade (demonstration)" and "Open this workspace" are read out as radio buttons. Announce them as ordinary buttons, and mark the current plan and active business in words.
6. **The five fine-tune sliders have no spoken name.** Attach each slider to its label.
7. **The conversation screen has no main heading.** Make the assistant's name the page heading there.
8. **Small targets.** Checkboxes (16 px), switches (20 px tall) and text links such as "Manage" and "View activity" are below a comfortable size. Enlarge the tappable area to at least 24 px without changing how they look.

### Light mode

9. **Reloading in light mode flashes dark, then fades to light.** The saved choice is applied too late. Apply it before the first paint and skip the fade when the theme changes.
10. **Orange text is too faint on light backgrounds** (2.6:1; 4.5:1 is the standard). Affects the Demonstration tags, orange links, "Current plan" and approval labels. Add a deeper orange used only for text in light mode; buttons and the orb keep Trinity Orange.
11. **Green, amber and red labels are slightly too faint in light mode** (3.6–4.2:1). Darken those three text colors for light mode.
12. **Unread notification text is too faint in both modes** (3.9:1 dark, 3.0:1 light). Use the standard secondary text color on that background.
13. **Pop-up messages stay black in light mode**, and the browser bar color stays black. Make both follow the chosen theme.
14. Once these pass, rename "Light (preview)" to "Light".

### Reduced motion

15. **"Full" motion is only half applied.** When the device asks for reduced motion and the customer picks "Full" in Settings, the orb animates but screen transitions stay off. Make the customer's explicit choice apply to both.

### Essential and Omni levels

16. **Moving from Omni down to Pro keeps a second business open.** Pro includes one business, but the second one stays active and visible. Return to the first business (or Personal) when the active one is no longer included; no data is removed.
17. **Essential shows a working "Proactive suggestions" switch** in Today and Notifications although the feature is locked. Show it as locked with the same upgrade prompt.
18. **Two locked actions are only hidden, not refused.** Connecting a Pro or Omni integration and accepting a proactive suggestion are blocked on screen but not re-checked behind it. Add the same check behind the screen so a future real backend adapter inherits the rule.
19. **"Sample data" tag sits above the locked suggestions prompt on Today at Essential.** Hide the tag when there is nothing to show.

## Checks after the fixes

- Repeat the keyboard walk-through, including onboarding from start to finish with no mouse.
- Re-measure text contrast on every screen in light and dark.
- Reload in light mode and confirm there is no dark flash.
- Repeat the Essential and Omni walk-throughs, plus Omni → Pro → Essential with two businesses.
- Confirm Spanish still has no untranslated text.

## Technical details

- Roving tabindex and arrow-key handling go into the shared `TabStrip`, `RadioCard` group and the `UpgradeDialog` tier picker, so every screen inherits them; `role="radio"` is removed from the action buttons in `plans.tsx` and `workspace.business.tsx`.
- Focus return: `DemoPanel`, `UpgradeDialog` and the mobile menu are opened from the UI store rather than a Radix trigger, so the opener is remembered in `ui-store.ts` and refocused in `onCloseAutoFocus`.
- Theme: an inline pre-hydration script in `__root.tsx` reads the saved appearance and sets the `dark` class and `color-scheme`; a short "no transitions" class is applied during a theme switch; `Toaster` theme and `theme-color` follow the preference.
- New tokens in `src/styles.css`: `--primary-text` (equals `--primary` in dark, deeper in light), and adjusted light values for `--success`, `--warning`, `--destructive`. `text-primary` usages on text move to the new token through the shared `DemoTag`, `Pill` and link styles.
- Reduced motion: the CSS media rule is skipped when `html[data-motion="full"]`.
- Tier rules: a pure function in `src/domain` decides the valid context for a tier and business list (used by `setTier`); tier checks added to `integrations.connect` and `insights.approve` in the demo adapter. New tests in `src/test/rules.test.ts`: Omni → Pro context reset, locked integration refused, locked suggestion refused.
- New interface strings get Spanish translations in `src/i18n/es.ts`.

## Not included

The Phase 2 document you attached (design upgrade, personalization, smart commands, pricing engine, QuickStart pack, checkout, license center and the rest) is a much larger piece of work and is not part of this plan. Its accessibility section overlaps with the fixes above. It can be planned next as its own plan.
