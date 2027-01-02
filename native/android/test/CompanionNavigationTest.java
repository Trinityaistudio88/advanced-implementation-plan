package studio.trinity.jarvis.companion;

public final class CompanionNavigationTest {
    public static void main(String[] args) {
        for (boolean chat : new boolean[]{false, true})
            for (boolean brief : new boolean[]{false, true})
                for (CompanionNavigation.Tab destination : CompanionNavigation.Tab.values()) {
                    CompanionNavigation.Tab expected = destination;
                    if ((destination == CompanionNavigation.Tab.CHAT && !chat) ||
                        (destination == CompanionNavigation.Tab.BRIEF && !brief))
                        expected = CompanionNavigation.Tab.DEVICE;
                    if (CompanionNavigation.resolve(destination, chat, brief) != expected)
                        throw new AssertionError("Permission-based navigation did not fail closed");
                }
        System.out.println("All 12 permission-navigation combinations passed");
    }
}
