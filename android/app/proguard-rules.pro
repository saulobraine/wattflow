# Keeps mínimos provados para Retrofit/serialização/Hilt (fundação A2).
# Ampliar somente por falha reproduzida em build release com R8 — nunca keep amplo preventivo.
-keepattributes Signature, InnerClasses, EnclosingMethod
-keepclassmembers,allowobfuscation interface * {
    @retrofit2.http.* <methods>;
}
-keep @kotlinx.serialization.Serializable class * { *; }
-if @kotlinx.serialization.Serializable class **
-keepclassmembernames class <1> {
    kotlinx.serialization.Serializable$Companion <fields>;
}
