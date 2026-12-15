package com.buymed.rfidtag;

import android.content.Context;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;

/**
 * Distinct sounds so the operator does not have to look at the screen:
 * tem thường = one short beep, tem gập = two beeps, không dán tem = three short low beeps +
 * vibration, anything else = error tone + vibration.
 */
final class Feedback {
    private ToneGenerator tone;
    private final Vibrator vibrator;
    private final Handler ui = new Handler(Looper.getMainLooper());
    /** Start of each beep of "không dán tem" (ms) and how long one lasts. */
    static final int[] NO_TAG_BEEPS = {0, 180, 360};
    static final int NO_TAG_BEEP_MS = 100;

    Feedback(Context ctx) {
        vibrator = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
        try {
            tone = new ToneGenerator(AudioManager.STREAM_MUSIC, 90);
        } catch (RuntimeException e) {
            tone = null; // some devices refuse a ToneGenerator; feedback is optional
        }
    }

    void play(LookupResult r, Settings s) {
        // Beeps still queued for the previous "không dán tem" must not sound over this result.
        ui.removeCallbacksAndMessages(null);
        if (s.sound() && tone != null) {
            switch (r.status) {
                case LookupResult.TEM_THUONG: tone.startTone(ToneGenerator.TONE_PROP_BEEP, 150); break;
                case LookupResult.TEM_GAP: tone.startTone(ToneGenerator.TONE_PROP_BEEP2, 300); break;
                case LookupResult.OTHER_TAG:
                case LookupResult.CONFIG: tone.startTone(ToneGenerator.TONE_PROP_ACK, 200); break;
                case LookupResult.NO_TAG: noTagBeeps(); break;
                default: tone.startTone(ToneGenerator.TONE_SUP_ERROR, 500); break;
            }
        }
        if (s.vibrate() && vibrator != null && !r.isTag() && r.status != LookupResult.CONFIG) {
            vibrate(new long[]{0, 120, 80, 120});
        }
    }

    /** Three short low beeps: a sound of its own, so it is not taken for a tag type or an error. */
    private void noTagBeeps() {
        for (int i = 0; i < NO_TAG_BEEPS.length; i++) {
            ui.postDelayed(new Runnable() {
                @Override public void run() {
                    ToneGenerator t = tone;
                    if (t == null) return;
                    try {
                        t.startTone(ToneGenerator.TONE_DTMF_1, NO_TAG_BEEP_MS);
                    } catch (RuntimeException ignored) {
                    }
                }
            }, NO_TAG_BEEPS[i]);
        }
    }

    @SuppressWarnings("deprecation")
    private void vibrate(long[] pattern) {
        try {
            if (Build.VERSION.SDK_INT >= 26) vibrator.vibrate(VibrationEffect.createWaveform(pattern, -1));
            else vibrator.vibrate(pattern, -1);
        } catch (RuntimeException ignored) {
        }
    }

    void release() {
        ui.removeCallbacksAndMessages(null);
        if (tone != null) tone.release();
        tone = null;
    }
}
