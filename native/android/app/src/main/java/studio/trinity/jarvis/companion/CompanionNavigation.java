package studio.trinity.jarvis.companion;

/** Presentation only; server and device authorization continue to gate each operation. */
final class CompanionNavigation {
    enum Tab { DEVICE, CHAT, BRIEF }
    static Tab resolve(Tab requested, boolean chatAllowed, boolean briefAllowed) {
        if (requested == Tab.CHAT && !chatAllowed) return Tab.DEVICE;
        if (requested == Tab.BRIEF && !briefAllowed) return Tab.DEVICE;
        return requested;
    }
}
