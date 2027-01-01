plugins { id("com.android.application") }
val firebase = mapOf(
    "google_app_id" to providers.environmentVariable("JARVIS_FIREBASE_APP_ID").orNull,
    "google_api_key" to providers.environmentVariable("JARVIS_FIREBASE_API_KEY").orNull,
    "gcm_defaultSenderId" to providers.environmentVariable("JARVIS_FIREBASE_SENDER_ID").orNull,
    "project_id" to providers.environmentVariable("JARVIS_FIREBASE_PROJECT_ID").orNull,
)
require(firebase.values.all { it.isNullOrBlank() } || firebase.values.all { !it.isNullOrBlank() }) {
    "Provide all four Firebase client identifiers or none."
}
android {
    namespace = "studio.trinity.jarvis.companion"
    compileSdk = 35
    defaultConfig {
        applicationId = "studio.trinity.jarvis.companion"
        minSdk = 26
        targetSdk = 35
        versionCode = 5
        versionName = "0.5.0"
        if (firebase.values.all { !it.isNullOrBlank() }) {
            firebase.forEach { (name, value) -> resValue("string", name, value!!) }
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies { implementation("com.google.firebase:firebase-messaging:25.0.1") }
