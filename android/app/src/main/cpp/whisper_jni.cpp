#include <jni.h>
#include <atomic>
#include <string>
#include <vector>
#include "whisper.h"

namespace {

// The Java-side Long handle points to this.
struct Handle {
    whisper_context *ctx = nullptr;
    // Bumped by every abort; a transcription stops when it differs from the value it started with.
    std::atomic<int> generation{0};
};

struct AbortState {
    const std::atomic<int> *current;
    int expected;
};

bool abort_cb(void *data) {
    auto *s = static_cast<AbortState *>(data);
    return s->current->load() != s->expected;
}

}  // namespace

extern "C" {

JNIEXPORT jlong JNICALL
Java_com_israeljulio_music_subtitles_WhisperEngine_nativeInit(JNIEnv *env, jclass, jstring path) {
    const char *p = env->GetStringUTFChars(path, nullptr);
    if (!p) return 0;
    whisper_context_params cp = whisper_context_default_params();
    cp.use_gpu = false;
    whisper_context *ctx = whisper_init_from_file_with_params(p, cp);
    env->ReleaseStringUTFChars(path, p);
    if (!ctx) return 0;
    Handle *h = new Handle();
    h->ctx = ctx;
    return reinterpret_cast<jlong>(h);
}

JNIEXPORT void JNICALL
Java_com_israeljulio_music_subtitles_WhisperEngine_nativeFree(JNIEnv *, jclass, jlong handle) {
    Handle *h = reinterpret_cast<Handle *>(handle);
    if (!h) return;
    whisper_free(h->ctx);
    delete h;
}

JNIEXPORT void JNICALL
Java_com_israeljulio_music_subtitles_WhisperEngine_nativeAbort(JNIEnv *, jclass, jlong handle) {
    Handle *h = reinterpret_cast<Handle *>(handle);
    if (h) h->generation.fetch_add(1);
}

JNIEXPORT jint JNICALL
Java_com_israeljulio_music_subtitles_WhisperEngine_nativeGeneration(JNIEnv *, jclass, jlong handle) {
    Handle *h = reinterpret_cast<Handle *>(handle);
    return h ? h->generation.load() : 0;
}

// Each item is "t0Ms\tt1Ms\ttext". Null on failure or abort.
JNIEXPORT jobjectArray JNICALL
Java_com_israeljulio_music_subtitles_WhisperEngine_nativeTranscribe(
        JNIEnv *env, jclass, jlong handle, jfloatArray samples, jint threads, jint generation) {
    Handle *h = reinterpret_cast<Handle *>(handle);
    if (!h || !samples) return nullptr;
    jsize n = env->GetArrayLength(samples);
    jfloat *data = env->GetFloatArrayElements(samples, nullptr);
    if (!data) return nullptr;

    whisper_full_params wp = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
    wp.language = "en";
    wp.translate = false;
    wp.no_context = true;
    wp.single_segment = false;
    wp.print_progress = false;
    wp.print_realtime = false;
    wp.print_timestamps = false;
    wp.print_special = false;
    wp.suppress_blank = true;
    wp.token_timestamps = true;
    wp.max_len = 48;
    wp.split_on_word = true;
    wp.n_threads = threads;
    wp.abort_callback = abort_cb;
    AbortState state{&h->generation, generation};
    wp.abort_callback_user_data = &state;

    int rc = whisper_full(h->ctx, wp, data, n);
    // JNI_ABORT: the samples were not modified, skip the copy back.
    env->ReleaseFloatArrayElements(samples, data, JNI_ABORT);
    if (rc != 0 || state.current->load() != state.expected) return nullptr;

    int count = whisper_full_n_segments(h->ctx);
    jclass strCls = env->FindClass("java/lang/String");
    jobjectArray out = env->NewObjectArray(count, strCls, nullptr);
    if (!out) return nullptr;
    for (int i = 0; i < count; i++) {
        long long t0 = whisper_full_get_segment_t0(h->ctx, i) * 10;
        long long t1 = whisper_full_get_segment_t1(h->ctx, i) * 10;
        const char *text = whisper_full_get_segment_text(h->ctx, i);
        std::string line = std::to_string(t0) + "\t" + std::to_string(t1) + "\t" + (text ? text : "");
        // Segment text can hold invalid UTF-8 (split multi-byte tokens); NewStringUTF would be unsafe.
        std::vector<jchar> wide;
        wide.reserve(line.size());
        for (size_t k = 0; k < line.size();) {
            unsigned char c = line[k];
            int len = c < 0x80 ? 1 : (c >> 5) == 6 ? 2 : (c >> 4) == 14 ? 3 : 0;
            unsigned cp = 0xFFFD;
            if (len == 0 || k + len > line.size()) {
                k++;
            } else {
                bool ok = true;
                cp = len == 1 ? c : (len == 2 ? c & 0x1F : c & 0x0F);
                for (int j = 1; j < len; j++) {
                    unsigned char cc = line[k + j];
                    if ((cc & 0xC0) != 0x80) { ok = false; break; }
                    cp = (cp << 6) | (cc & 0x3F);
                }
                if (ok) k += len; else { cp = 0xFFFD; k++; }
            }
            wide.push_back(static_cast<jchar>(cp));
        }
        jstring s = env->NewString(wide.data(), static_cast<jsize>(wide.size()));
        env->SetObjectArrayElement(out, i, s);
        env->DeleteLocalRef(s);
    }
    return out;
}

}  // extern "C"
