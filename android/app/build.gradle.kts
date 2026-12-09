import com.android.build.api.variant.BuildConfigField
import java.net.URI
import java.util.Locale

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.hilt)
    alias(libs.plugins.ksp)
    alias(libs.plugins.jacoco)
    alias(libs.plugins.google.services) apply false
}

// Push FCM (Fase 2): o plugin google-services so entra quando o json existe
// (injetado por CI/entorno, nunca commitado — ver android/.gitignore). Sem o
// arquivo o app compila e roda; em runtime o push fica Indisponivel honesto.
if (file("google-services.json").exists()) {
    apply(plugin = "com.google.gms.google-services")
}

/** Validador de origem herdado do build TWA: HTTPS, sem credenciais/caminho/query/fragmento. */
fun httpsOrigin(propertyName: String, value: String): String {
    val message = "$propertyName deve ser uma origem HTTPS, sem credenciais, caminho, query ou fragmento."
    val origin: URI = try {
        URI.create(value)
    } catch (exception: IllegalArgumentException) {
        throw GradleException(message, exception)
    }
    if (origin.scheme != "https" || origin.host.isNullOrEmpty() || origin.rawUserInfo != null ||
        origin.rawQuery != null || origin.rawFragment != null ||
        !(origin.rawPath == "" || origin.rawPath == "/") || origin.port == 0 || origin.port > 65535 ||
        origin.rawAuthority.endsWith(":")
    ) {
        throw GradleException(message)
    }
    val port = if (origin.port == 443) -1 else origin.port
    return URI("https", null, origin.host.lowercase(Locale.ROOT), port, null, null, null).toASCIIString()
}

val canonicalOrigin: Provider<String> = providers.gradleProperty("wattflowCanonicalOrigin")
    .map { httpsOrigin("wattflowCanonicalOrigin", it) }
    .orElse(providers.provider {
        throw GradleException("Release prod exige -PwattflowCanonicalOrigin com a origem HTTPS canônica verificada.")
    })
val stagingOrigin: Provider<String> = providers.gradleProperty("wattflowStagingOrigin")
    .map { httpsOrigin("wattflowStagingOrigin", it) }
    .orElse(providers.provider {
        throw GradleException("Release staging exige -PwattflowStagingOrigin com a origem HTTPS de homologação.")
    })
val debugOrigin: Provider<String> = providers.gradleProperty("wattflowDebugOrigin")
    .map { httpsOrigin("wattflowDebugOrigin", it) }
val loopbackOrigin = "http://127.0.0.1:3000"
val signingStoreFile = providers.gradleProperty("signing.storeFile")
val configuredVersionCode = providers.gradleProperty("versionCode")
    .map { it.toInt() }
    .orElse(1)

android {
    namespace = "app.wattflow.android"
    compileSdk = 36
    buildToolsVersion = "36.0.0"

    defaultConfig {
        applicationId = "app.wattflow.android"
        minSdk = 26
        targetSdk = 36
        versionCode = configuredVersionCode.get()
        versionName = "1.0.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    signingConfigs {
        create("release") {
            val storePath = signingStoreFile.orNull
            if (storePath != null) {
                storeFile = file(storePath)
                storePassword = providers.gradleProperty("signing.storePassword").orNull
                keyAlias = providers.gradleProperty("signing.keyAlias").orNull
                keyPassword = providers.gradleProperty("signing.keyPassword").orNull
            }
        }
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            enableUnitTestCoverage = true
            isMinifyEnabled = false
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            if (signingStoreFile.orNull != null) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    flavorDimensions += "env"
    productFlavors {
        create("dev") {
            dimension = "env"
            applicationIdSuffix = ".dev"
        }
        create("staging") {
            dimension = "env"
            applicationIdSuffix = ".staging"
        }
        create("prod") {
            dimension = "env"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

androidComponents {
    onVariants(selector().all()) { variant ->
        val isDebug = variant.buildType == "debug"
        val originProvider: Provider<String> = when {
            variant.flavorName == "dev" -> debugOrigin.orElse(providers.provider { loopbackOrigin })
            isDebug -> debugOrigin.orElse(providers.provider { loopbackOrigin })
            variant.flavorName == "staging" -> stagingOrigin
            else -> canonicalOrigin
        }
        // Provider preguiçoso: a origem obrigatória de release só é exigida ao
        // gerar o BuildConfig daquela variante (assembleDebug não pode falhar por ela).
        val baseUrlProvider = originProvider.map {
            BuildConfigField("String", "\"${it.removeSuffix("/")}/\"", null)
        }
        variant.buildConfigFields.put("BASE_URL", baseUrlProvider)
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.ui.graphics)
    implementation(libs.compose.ui.tooling.preview)
    implementation(libs.compose.material3)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.hilt.navigation.compose)
    implementation(libs.hilt.android)
    ksp(libs.hilt.compiler)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.retrofit)
    implementation(libs.retrofit.kotlinx.serialization.converter)
    implementation(libs.okhttp)
    implementation(libs.okhttp.sse)
    // Push FCM Fase 2: BoM sempre presente (compila sem json); configuracao
    // real so com google-services.json. DataStore: deviceId de instalacao.
    implementation(platform(libs.firebase.bom))
    implementation(libs.firebase.messaging)
    implementation(libs.androidx.datastore.preferences)

    testImplementation(libs.junit)
    testImplementation(libs.mockwebserver)
    testImplementation(libs.kotlinx.coroutines.test)
    androidTestImplementation(libs.androidx.test.ext.junit)
    androidTestImplementation(libs.espresso.core)
    androidTestImplementation(platform(libs.compose.bom))
    androidTestImplementation(libs.compose.ui.test.junit4)
    debugImplementation(libs.compose.ui.tooling)
}



val jacocoDevDebugUnitTestReport by tasks.registering(JacocoReport::class) {
    dependsOn("testDevDebugUnitTest")
    reports {
        xml.required = true
        html.required = true
        csv.required = false
    }
    val fileFilter = listOf(
        "**/R.class",
        "**/R\$*.class",
        "**/BuildConfig.*",
        "**/Manifest*.*",
        "**/*Test*.*",
        "**/*IT*.*"
    )
    val javacClasses = fileTree("$buildDir/intermediates/javac/devDebug") {
        include("**/*.class")
        exclude(fileFilter)
    }
    val kotlinClasses = fileTree("$buildDir/tmp/kotlin-classes/devDebug") {
        include("**/*.class")
        exclude(fileFilter)
    }
    sourceDirectories.from(files("src/main/java"))
    classDirectories.from(files(javacClasses, kotlinClasses))
    executionData.from(
        fileTree("$buildDir/outputs/unit_test_code_coverage") { include("**/*.exec") },
        fileTree("$buildDir/jacoco") { include("**/*.exec") }
    )
}
