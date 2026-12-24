// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.PointF;
import android.opengl.GLSurfaceView;
import android.text.Editable;
import android.text.InputType;
import android.text.SpanWatcher;
import android.text.Spannable;
import android.text.Spanned;
import android.text.TextWatcher;
import android.text.method.PasswordTransformationMethod;
import android.util.SparseArray;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.BaseInputConnection;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import org.json.JSONException;
import org.json.JSONObject;

final class PlayerInput {
    private final EgretPlayerView owner;
    private final Activity activity;
    private final SparseArray<PointF> pointers = new SparseArray<>();
    private final java.util.LinkedHashMap<Integer,String> pressedKeys=new java.util.LinkedHashMap<>();
    private AlertDialog editor;
    /** The field of the open dialog, which session of the game types in it, and whether the game writes into it right now. */
    private EditText field;
    private int fieldSession;
    private boolean writing;
    /** What the game wrote while a keyboard still composed, and the words of the field that it wrote it for. */
    private String draft, draftWas;
    int events, edits;
    /** {@code MotionEvent.FLAG_CANCELED} of Android 13. An older one never sets it. */
    private static final int FLAG_CANCELED = 0x20;

    PlayerInput(EgretPlayerView owner, Activity activity, GLSurfaceView surface, ProjectAssets project) {
        this.owner = owner;
        this.activity = activity;
        if(owner.windowControlsVersion()==1){
            surface.setFocusableInTouchMode(true);
            surface.setOnKeyListener((view,keyCode,event)->gameKey(keyCode,event));
            surface.setOnFocusChangeListener((view,focused)->{if(!focused)cancelKeys();});
        }
        surface.setOnTouchListener((view, event) -> {
            if (!owner.isPlaying()) return false;
            float sx = project.width / (float) Math.max(1, view.getWidth());
            float sy = project.height / (float) Math.max(1, view.getHeight());
            int at = event.getActionIndex();
            switch (event.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    // The first finger of a new gesture: none of an earlier one is left, whatever became of its end.
                    cancelPointers();
                case MotionEvent.ACTION_POINTER_DOWN:
                    point("down", event.getPointerId(at), event.getX(at) * sx, event.getY(at) * sy);
                    return true;
                case MotionEvent.ACTION_MOVE:
                    for (int i = 0; i < event.getPointerCount(); i++)
                        point("move", event.getPointerId(i), event.getX(i) * sx, event.getY(i) * sy);
                    return true;
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_POINTER_UP:
                    // Android 13 takes one finger back this way, such as a palm, while the others go on.
                    point((event.getFlags() & FLAG_CANCELED) != 0 ? "cancel" : "up", event.getPointerId(at),
                        event.getX(at) * sx, event.getY(at) * sy);
                    pointers.remove(event.getPointerId(at));
                    return true;
                case MotionEvent.ACTION_CANCEL:
                    cancelPointers();
                    return true;
                default: return false;
            }
        });
        surface.setOnGenericMotionListener((view, event) -> {
            if (!owner.isPlaying() || event.getActionMasked() != MotionEvent.ACTION_SCROLL) return false;
            float sx = project.width / (float) Math.max(1, view.getWidth());
            float sy = project.height / (float) Math.max(1, view.getHeight());
            float unit = 48 * view.getResources().getDisplayMetrics().density;
            send("scroll", event.getPointerId(0), event.getX() * sx, event.getY() * sy,
                -event.getAxisValue(MotionEvent.AXIS_HSCROLL) * unit * sx,
                -event.getAxisValue(MotionEvent.AXIS_VSCROLL) * unit * sy, null);
            return true;
        });
    }

    // Do not consume OS navigation, volume, or unrecognized hardware keys.
    private static String gameCode(int code){
        if(code>=KeyEvent.KEYCODE_A&&code<=KeyEvent.KEYCODE_Z)return "Key"+(char)('A'+code-KeyEvent.KEYCODE_A);
        if(code>=KeyEvent.KEYCODE_0&&code<=KeyEvent.KEYCODE_9)return "Digit"+(char)('0'+code-KeyEvent.KEYCODE_0);
        if(code>=KeyEvent.KEYCODE_F1&&code<=KeyEvent.KEYCODE_F12)return "F"+(code-KeyEvent.KEYCODE_F1+1);
        switch(code){
            case KeyEvent.KEYCODE_SPACE:return "Space";
            case KeyEvent.KEYCODE_ENTER:return "Enter";
            case KeyEvent.KEYCODE_ESCAPE:return "Escape";
            case KeyEvent.KEYCODE_TAB:return "Tab";
            case KeyEvent.KEYCODE_DEL:return "Backspace";
            case KeyEvent.KEYCODE_FORWARD_DEL:return "Delete";
            case KeyEvent.KEYCODE_DPAD_UP:return "ArrowUp";
            case KeyEvent.KEYCODE_DPAD_DOWN:return "ArrowDown";
            case KeyEvent.KEYCODE_DPAD_LEFT:return "ArrowLeft";
            case KeyEvent.KEYCODE_DPAD_RIGHT:return "ArrowRight";
            case KeyEvent.KEYCODE_SHIFT_LEFT:return "ShiftLeft";
            case KeyEvent.KEYCODE_SHIFT_RIGHT:return "ShiftRight";
            case KeyEvent.KEYCODE_CTRL_LEFT:return "ControlLeft";
            case KeyEvent.KEYCODE_CTRL_RIGHT:return "ControlRight";
            case KeyEvent.KEYCODE_ALT_LEFT:return "AltLeft";
            case KeyEvent.KEYCODE_ALT_RIGHT:return "AltRight";
            default:return null;
        }
    }
    private boolean gameKey(int keyCode,KeyEvent value){
        String code=gameCode(keyCode);
        if(code==null||!owner.isPlaying()||(value.getAction()!=KeyEvent.ACTION_DOWN&&value.getAction()!=KeyEvent.ACTION_UP))return false;
        boolean down=value.getAction()==KeyEvent.ACTION_DOWN;
        if(down)pressedKeys.put(keyCode,code);else if(pressedKeys.remove(keyCode)==null)return true;
        int unicode=value.getUnicodeChar();String key=unicode>=32&&unicode!=127&&Character.isValidCodePoint(unicode)?new String(Character.toChars(unicode)):code;
        sendKey(down?"keyDown":"keyUp",code,key,value.getRepeatCount()>0,value.isShiftPressed(),value.isCtrlPressed(),value.isAltPressed(),value.isMetaPressed());return true;
    }
    private void sendKey(String type,String code,String key,boolean repeat,boolean shift,boolean ctrl,boolean alt,boolean meta){
        try{owner.input(new JSONObject().put("type",type).put("code",code).put("key",key).put("repeat",repeat)
            .put("shiftKey",shift).put("ctrlKey",ctrl).put("altKey",alt).put("metaKey",meta));events++;}
        catch(JSONException failure){owner.reportFailure("Invalid keyboard input");}
    }
    void cancelKeys(){
        for(String code:pressedKeys.values())sendKey("keyUp",code,code,false,false,false,false,false);
        pressedKeys.clear();
    }

    private void point(String type, int id, float x, float y) {
        PointF previous = pointers.get(id);
        send(type, id, x, y, previous == null ? 0 : x - previous.x, previous == null ? 0 : y - previous.y, null);
        pointers.put(id, new PointF(x, y));
    }

    private void cancelPointers() {
        for (int i = 0; i < pointers.size(); i++) {
            PointF p = pointers.valueAt(i);
            send("cancel", pointers.keyAt(i), p.x, p.y, 0, 0, null);
        }
        pointers.clear();
    }

    private void send(String type, int id, float x, float y, float dx, float dy, String text) {
        try {
            JSONObject event = new JSONObject().put("type", type).put("id", id)
                .put("x", x).put("y", y).put("dx", dx).put("dy", dy);
            if (text != null) event.put("text", text);
            events++;
            owner.input(event);
        } catch (JSONException e) { owner.reportFailure("Invalid input: " + e); }
    }

    void edit(String initial) {
        if (!owner.isPlaying() || activity.isFinishing() || activity.isDestroyed()) return;
        if (editor != null) editor.dismiss();
        EditText field = new EditText(activity);
        field.setSingleLine(true);
        field.setImeOptions(EditorInfo.IME_ACTION_DONE);
        field.setText(initial);
        field.setSelection(field.length());
        field.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void afterTextChanged(Editable s) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {
                send("text", -1, 0, 0, 0, 0, s.toString());
            }
        });
        AlertDialog dialog = new AlertDialog.Builder(activity).setView(field)
            .setPositiveButton(android.R.string.ok, (d, which) -> send("submit", -1, 0, 0, 0, 0, field.getText().toString()))
            .create();
        editor = dialog;
        dialog.setOnDismissListener(d -> { if (editor == dialog) editor = null; });
        field.setOnEditorActionListener((v, action, key) -> {
            if (action != EditorInfo.IME_ACTION_DONE && (key == null || key.getKeyCode() != KeyEvent.KEYCODE_ENTER
                || key.getAction() != KeyEvent.ACTION_DOWN)) return false;
            send("submit", -1, 0, 0, 0, 0, field.getText().toString());
            dialog.dismiss();
            return true;
        });
        field.requestFocus();
        dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
        dialog.show();
        edits++;
    }

    /** Dots stand for what is typed. The field cannot be copied, no keyboard learns from it and no service offers to keep it. */
    private static void hide(EditText field, boolean digits) {
        field.setRawInputType(digits ? InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_VARIATION_PASSWORD
                : InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        field.setTransformationMethod(PasswordTransformationMethod.getInstance());
        field.setImeOptions(field.getImeOptions() | EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
    }

    /**
     * Has a field show other words than it does. Only what is different is taken away and put in, so the caret stays where
     * it is among the others.
     */
    private static void replace(Editable words, String text) {
        int length = words.length(), first = 0, last = 0, least = Math.min(length, text.length());
        while (first < least && words.charAt(first) == text.charAt(first)) first++;
        while (last < least - first && words.charAt(length - 1 - last) == text.charAt(text.length() - 1 - last)) last++;
        words.replace(first, length - last, text, first, text.length() - last);
    }

    /**
     * What a game writes into its open field, as one that takes away characters does. It follows the words that the game was
     * told last: where the field has others by now, the game is told of those and writes again. Words that a keyboard still
     * composes are left alone until they are done.
     */
    Runnable writeEditor(String json, ProjectHostServices.Reply reply) {
        try {
            JSONObject options = new JSONObject(json);
            String text = options.getString("text"), was = options.getString("was");
            Editable words = editor != null && field != null && options.getInt("editorId") == fieldSession ? field.getText() : null;
            if (words != null) {
                draft = text;
                draftWas = was;
                writeDraft(words);
            }
            reply.resolve("true");
        } catch (JSONException error) { reply.reject("Invalid editor text"); }
        return null;
    }

    /** Has the open field show what the game wrote, unless it has other words by now or a keyboard composes some of them. */
    private void writeDraft(Editable words) {
        if (draft == null || BaseInputConnection.getComposingSpanStart(words) >= 0) return;
        String text = draft;
        draft = null;
        if (!words.toString().equals(draftWas)) return;
        writing = true;
        try { replace(words, text); }
        finally { writing = false; }
    }

    /** A keyboard may be done with its words without changing them, as when the caret is put elsewhere: tells so from its marks. */
    private void watchComposing(EditText field) {
        field.getText().setSpan(new SpanWatcher() {
            @Override public void onSpanAdded(Spannable words, Object what, int start, int end) { }
            @Override public void onSpanChanged(Spannable words, Object what, int s, int e, int start, int end) { }
            @Override public void onSpanRemoved(Spannable words, Object what, int start, int end) {
                // After the change that takes the mark away, which may put other words in.
                if (draft != null) field.post(() -> { if (field == PlayerInput.this.field) writeDraft(field.getText()); });
            }
        }, 0, field.length(), Spanned.SPAN_INCLUSIVE_INCLUSIVE);
    }

    /** A dialog is a single input session. Dismissal and submission settle the same reply once. */
    Runnable openEditor(String json, ProjectHostServices.Reply reply) {
        try {
            JSONObject options = new JSONObject(json);
            String initial = options.optString("text", "");
            boolean multiline = options.optBoolean("multiline", false);
            boolean password = options.optBoolean("password", false);
            if (password && multiline) { reply.reject("Invalid editor request"); return null; }
            if (!owner.isPlaying() || activity.isFinishing() || activity.isDestroyed()) {
                reply.reject("Editor requires a foreground game");
                return null;
            }
            if (editor != null) editor.dismiss();
            EditText field = new EditText(activity);
            field.setSingleLine(!multiline);
            field.setImeOptions(EditorInfo.IME_FLAG_NO_EXTRACT_UI | EditorInfo.IME_FLAG_NO_FULLSCREEN
                    | (multiline ? EditorInfo.IME_ACTION_NONE : EditorInfo.IME_ACTION_DONE));
            int session = options.optInt("editorId", 0);
            boolean digitsOnly = options.optBoolean("digitsOnly", false);
            if (digitsOnly) field.setKeyListener(android.text.method.DigitsKeyListener.getInstance("0123456789"));
            boolean telephone = "tel".equals(options.optString("inputMode"));
            if (password) hide(field, digitsOnly || telephone);
            else if (telephone) field.setRawInputType(InputType.TYPE_CLASS_PHONE);
            int maxLength = options.optInt("maxLength", 8192);
            if (maxLength < 1 || maxLength > 8192) { reply.reject("Invalid editor length"); return null; }
            field.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(maxLength)});
            field.setText(initial);
            field.setSelection(field.length());
            AlertDialog dialog = new AlertDialog.Builder(activity).setView(field)
                    .setPositiveButton(android.R.string.ok, (d, which) -> {
                        try {
                            reply.resolve(new JSONObject().put("status", "confirmed")
                                    .put("text", field.getText().toString()).toString());
                        } catch (JSONException error) { reply.reject("Invalid edited text"); }
                    })
                    .setNegativeButton(android.R.string.cancel, null).create();
            editor = dialog;
            this.field = field;
            fieldSession = session;
            draft = null;
            if (session > 0) {
                final boolean[] focused = {false};
                Runnable reportFocus = () -> {
                    if (editor == dialog && dialog.isShowing() && field.hasFocus() && !focused[0]) {
                        focused[0] = true;
                        send("editorFocus", session, 0, 0, 0, 0, null);
                    }
                };
                field.setOnFocusChangeListener((view, hasFocus) -> { if (hasFocus) reportFocus.run(); });
                dialog.setOnShowListener(ignored -> { field.requestFocus(); reportFocus.run(); });
                field.addTextChangedListener(new TextWatcher() {
                    @Override public void beforeTextChanged(CharSequence s, int st, int count, int after) { }
                    @Override public void onTextChanged(CharSequence s, int st, int before, int count) { }
                    @Override public void afterTextChanged(Editable s) {
                        if (editor != dialog || !focused[0] || writing) return;
                        draft = null;
                        send("editorChange", session, 0, 0, 0, 0, s.toString());
                    }
                });
                watchComposing(field);
            }
            dialog.setOnDismissListener(d -> {
                if (editor == dialog) {
                    editor = null;
                    this.field = null;
                }
                reply.resolve("{\"status\":\"canceled\"}");
            });
            field.setOnEditorActionListener((v, action, event) -> {
                if (multiline || action != EditorInfo.IME_ACTION_DONE) return false;
                dialog.getButton(AlertDialog.BUTTON_POSITIVE).performClick();
                return true;
            });
            field.requestFocus();
            dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
            dialog.show();
            edits++;
            return dialog::dismiss;
        } catch (JSONException error) {
            reply.reject("Invalid editor request");
            return null;
        }
    }

    void stop() {
        cancelPointers();
        cancelKeys();
        if (editor != null) { editor.dismiss(); editor = null; }
        field = null;
    }
}
