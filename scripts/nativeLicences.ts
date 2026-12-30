// The licences of what is in the APK besides npm packages, looked up by hand: in the library's POM, and the text in its own
// repository. A group that is not here stops the build.
import type { Native } from './licenceRules';

/** Packages without a licence file and without an author, by how their names start. The same as in react-native/LICENSE. */
export const AUTHORS: Record<string, string> = {
  '@react-native/': 'Meta Platforms, Inc. and affiliates.',
};

const APACHE = { licence: 'Apache-2.0', text: 'Apache-2.0.txt' };
const EXPO = { licence: 'MIT', text: '../../node_modules/expo/LICENSE' };
const META = { licence: 'MIT', text: '../../node_modules/react-native/LICENSE' };
const FACEBOOK = { licence: 'MIT', text: 'facebook.txt' };

const REACT = 'com.facebook.react';
const HERMES = 'com.facebook.hermes';
const FRESCO = 'com.facebook.fresco';
const KOTLIN = 'org.jetbrains.kotlin';
const PLAY = 'com.google.android.gms';
const ONNX = 'com.microsoft.onnxruntime';

const LABELS = '../../modules/labels/licences/';

export const NATIVE: Native[] = [
  // Android and Kotlin.
  { name: 'AndroidX', in: ['androidx.*'], ...APACHE },
  { name: 'Material Components for Android', in: ['com.google.android.material'], ...APACHE },
  { name: 'Kotlin', in: [KOTLIN], ...APACHE, notice: 'kotlin.txt' },
  { name: 'ThreeTen backport', in: [KOTLIN], licence: 'BSD-3-Clause', text: 'threeten.txt' },
  { name: 'Kotlin coroutines', in: ['org.jetbrains.kotlinx'], ...APACHE, notice: 'coroutines.txt' },
  { name: 'JetBrains annotations', in: ['org.jetbrains'], ...APACHE },

  // React Native and what is compiled into it.
  { name: 'React Native for Android', in: [REACT], ...META },
  { name: 'Hermes', in: [HERMES], ...META },
  { name: 'Yoga', in: ['com.facebook.yoga'], ...FACEBOOK },
  { name: 'Infer annotations', in: ['com.facebook.infer.annotation'], ...FACEBOOK },
  { name: 'fbjni', in: ['com.facebook.fbjni'], ...APACHE },
  { name: 'SoLoader', in: ['com.facebook.soloader'], ...APACHE },
  { name: 'Folly', in: [REACT], ...APACHE, notice: 'folly.txt' },
  { name: 'glog', in: [REACT], licence: 'BSD-3-Clause', text: 'glog.txt' },
  { name: 'double-conversion', in: [REACT], licence: 'BSD-3-Clause', text: 'double-conversion.txt' },
  { name: 'fmt', in: [REACT], licence: 'MIT', text: 'fmt.txt' },
  { name: 'fast_float', in: [REACT, HERMES], licence: 'MIT', text: 'fast_float.txt' },
  { name: 'Boost', in: [REACT, HERMES, KOTLIN], licence: 'BSL-1.0', text: 'BSL-1.0.txt' },
  { name: 'Dragonbox', in: [HERMES], licence: 'BSL-1.0', text: 'BSL-1.0.txt' },
  { name: 'dtoa', in: [HERMES], licence: 'Its own terms', text: 'dtoa.txt' },
  { name: 'AsmJit', in: [HERMES], licence: 'Zlib', text: 'asmjit.txt' },
  { name: 'LLVM', in: [HERMES], licence: 'Apache-2.0 WITH LLVM-exception', text: 'LLVM.txt', notice: 'llvm-hermes.txt' },
  { name: 'libc++', in: [REACT], licence: 'Apache-2.0 WITH LLVM-exception', text: 'LLVM.txt' },

  // Pictures.
  { name: 'Fresco', in: [FRESCO], ...META },
  { name: 'Bolts', in: ['com.parse.bolts'], licence: 'BSD-3-Clause', text: 'bolts.txt' },
  { name: 'libwebp', in: [FRESCO], licence: 'BSD-3-Clause', text: 'libwebp.txt' },
  { name: 'GIFLIB', in: [FRESCO], licence: 'MIT', text: 'giflib.txt' },
  { name: 'libjpeg-turbo', in: [FRESCO], licence: 'IJG AND BSD-3-Clause', text: 'libjpeg-turbo.txt' },

  // Expo's own native parts, which are all in one repository.
  { name: 'Expo modules', in: ['host.exp.exponent', 'expo.modules.*'], ...EXPO },
  { name: 'Expo Modules 2', in: ['io.github.expo'], licence: 'MIT', text: 'expo-modules-2.txt' },
  { name: 'Kolibri', in: ['io.github.expo.kolibri'], ...EXPO },
  { name: 'Pika', in: ['io.github.expo.pika'], licence: 'MIT', text: 'pika.txt' },
  { name: 'SQLite', in: ['expo-sqlite'], licence: 'Public domain', text: 'sqlite.txt' },

  // Files and the network.
  { name: 'OkHttp', in: ['com.squareup.okhttp3'], ...APACHE },
  { name: 'Public Suffix List', in: ['com.squareup.okhttp3'], licence: 'MPL-2.0', text: 'MPL-2.0.txt', notice: 'public-suffix-list.txt' },
  { name: 'Okio', in: ['com.squareup.okio'], ...APACHE },
  { name: 'zstd-kmp', in: ['com.squareup.zstd'], ...APACHE },
  { name: 'Zstandard', in: ['com.squareup.zstd'], licence: 'BSD-3-Clause', text: 'zstd.txt' },
  { name: 'Brotli', in: ['org.brotli'], licence: 'MIT', text: 'brotli.txt' },
  { name: 'Commons IO', in: ['commons-io'], ...APACHE, notice: 'commons-io.txt' },
  { name: 'Commons Codec', in: ['commons-codec'], ...APACHE, notice: 'commons-codec.txt' },
  { name: 'Gson', in: ['com.google.code.gson'], ...APACHE },

  // Small ones for the compiler.
  { name: 'Guava', in: ['com.google.guava', PLAY], ...APACHE },
  { name: 'Error Prone annotations', in: ['com.google.errorprone'], ...APACHE },
  { name: 'JSpecify', in: ['org.jspecify'], ...APACHE },
  { name: 'JSR 305', in: ['com.google.code.findbugs'], ...APACHE, notice: 'jsr305.txt' },
  { name: 'JSR 330', in: ['javax.inject'], ...APACHE },

  // Google Play services, and what its own list of licences has besides the above.
  { name: 'Google Play services', in: [PLAY], licence: 'Google\'s own terms', text: 'play-services.txt' },
  { name: 'Animal Sniffer', in: [PLAY], licence: 'MIT', text: 'animal-sniffer.txt' },
  { name: 'apksig', in: [PLAY], ...APACHE },
  { name: 'Checker Framework annotations', in: [PLAY], licence: 'MIT', text: 'checker-framework.txt' },
  { name: 'Google Auto', in: [PLAY], ...APACHE },
  { name: 'J2ObjC', in: [PLAY], ...APACHE, notice: 'j2objc.txt' },
  { name: 'JsInterop annotations', in: [PLAY], ...APACHE },
  { name: 'JSR 250', in: [PLAY], ...APACHE },
  { name: 'kotlinx.atomicfu', in: [PLAY], ...APACHE },
  { name: 'Protocol Buffers', in: [PLAY], licence: 'BSD-3-Clause', text: 'protobuf.txt' },
  { name: 'SafeParcelable', in: [PLAY], ...APACHE },
  { name: 'Tink', in: [PLAY], ...APACHE },

  // Copied into npm packages, from the notices in their files.
  { name: 'React Navigation', in: ['expo-router'], licence: 'MIT', text: 'react-navigation.txt' },
  { name: 'Node.js', in: ['expo-file-system', '@react-native/js-polyfills'], licence: 'MIT', text: 'node.txt' },
  { name: 'web-streams-polyfill', in: ['expo'], licence: 'MIT', text: 'web-streams-polyfill.txt' },
  { name: 'abort-controller', in: ['react-native'], licence: 'MIT', text: 'abort-controller.txt' },
  { name: 'bezier-easing', in: ['react-native'], licence: 'MIT', text: 'bezier-easing.txt' },
  { name: 'regex-weburl', in: ['react-native'], licence: 'MIT', text: 'regex-weburl.txt' },
  { name: 'whatwg-url', in: ['react-native'], licence: 'MIT', text: 'whatwg-url.txt' },
  { name: 'Deno', in: ['@expo/metro-runtime'], licence: 'MIT', text: 'deno.txt' },
  { name: 'EaselJS', in: ['react-native-svg'], licence: 'MIT', text: 'easeljs.txt' },
  { name: 'svg-parser', in: ['react-native-svg'], licence: 'MIT', text: 'svg-parser.txt' },
  { name: 'TraceKit', in: ['stacktrace-parser'], licence: 'MIT', text: 'tracekit.txt' },

  // Reading labels.
  { name: 'ONNX Runtime', in: [ONNX], licence: 'MIT', text: `${LABELS}onnxruntime.txt` },
  { name: 'ONNX Runtime, what it contains', in: [ONNX], licence: 'Several licences', text: `${LABELS}onnxruntime-third-party.txt` },
  { name: 'PP-OCRv6', in: [ONNX], licence: 'Apache-2.0', text: `${LABELS}pp-ocr.txt` },
];
