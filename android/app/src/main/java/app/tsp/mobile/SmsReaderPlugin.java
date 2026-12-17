package app.tsp.mobile;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.database.ContentObserver;
import android.database.Cursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.ContactsContract;
import android.provider.Telephony;
import android.telephony.SubscriptionInfo;
import android.telephony.SubscriptionManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.List;
import java.util.regex.Pattern;

@CapacitorPlugin(
    name = "SmsReader",
    permissions = {
        @Permission(alias = "sms", strings = { Manifest.permission.READ_SMS }),
        @Permission(alias = "contacts", strings = { Manifest.permission.READ_CONTACTS }),
        @Permission(alias = "phoneState", strings = { Manifest.permission.READ_PHONE_STATE })
    }
)
public class SmsReaderPlugin extends Plugin {

    private final Handler watchHandler = new Handler(Looper.getMainLooper());
    private ContentObserver smsObserver = null;
    private Runnable pollRunnable = null;
    private Runnable timeoutRunnable = null;
    private long snapshotMaxId = 0L;
    private Pattern activeFailPattern = null;
    private Pattern activeOkPattern = null;
    private String activeFailTitle = "Sarrifku waa fashilmay";
    private String activeOkTitle = "Sarrifku waa guulaystay";
    private String activeUnknownTitle = "Fariinta Sarrifka";
    private boolean watching = false;

    @PluginMethod
    public void requestSmsPermission(PluginCall call) {
        if (getPermissionState("sms") == PermissionState.GRANTED) {
            JSObject res = new JSObject();
            res.put("granted", true);
            call.resolve(res);
            return;
        }
        requestPermissionForAlias("sms", call, "requestSmsPermCallback");
    }

    @PermissionCallback
    private void requestSmsPermCallback(PluginCall call) {
        JSObject res = new JSObject();
        res.put("granted", getPermissionState("sms") == PermissionState.GRANTED);
        call.resolve(res);
    }

    @PluginMethod
    public void getInbox(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            requestPermissionForAlias("sms", call, "getInboxPermCallback");
            return;
        }
        readInboxInternal(call);
    }

    @PermissionCallback
    private void getInboxPermCallback(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            JSObject res = new JSObject();
            res.put("messages", new JSArray());
            res.put("sims", new JSArray());
            res.put("permissionDenied", true);
            call.resolve(res);
            return;
        }
        readInboxInternal(call);
    }

    @SuppressLint("MissingPermission")
    private void readInboxInternal(PluginCall call) {
        int limit = Math.max(10, Math.min(300, call.getInt("limit", 120)));
        Context context = getContext();

        Uri[] candidateUris = new Uri[] {
            Telephony.Sms.Inbox.CONTENT_URI,
            Uri.parse("content://sms/inbox"),
            Uri.parse("content://sms")
        };

        Cursor cursor = null;
        Exception lastError = null;
        JSArray messages = new JSArray();

        try {
            for (int i = 0; i < candidateUris.length; i++) {
                Uri uri = candidateUris[i];
                String selection = (i == 2) ? "type = 1" : null;
                try {
                    cursor = context.getContentResolver().query(
                        uri,
                        null,
                        selection,
                        null,
                        "date DESC"
                    );
                    if (cursor != null) {
                        break;
                    }
                } catch (Exception e) {
                    lastError = e;
                }
            }

            if (cursor == null) {
                if (lastError != null) {
                    call.reject("Inbox query failed: " + lastError.getMessage());
                } else {
                    call.reject("Unable to query SMS inbox.");
                }
                return;
            }

            int idxId = cursor.getColumnIndex("_id");
            int idxAddress = cursor.getColumnIndex("address");
            int idxBody = cursor.getColumnIndex("body");
            int idxDate = cursor.getColumnIndex("date");
            int idxSubId = cursor.getColumnIndex("sub_id");
            if (idxSubId < 0) {
                idxSubId = cursor.getColumnIndex("sim_id");
            }

            int count = 0;
            while (cursor.moveToNext() && count < limit) {
                String id = idxId >= 0 ? cursor.getString(idxId) : String.valueOf(count);
                String address = idxAddress >= 0 ? cursor.getString(idxAddress) : "";
                String body = idxBody >= 0 ? cursor.getString(idxBody) : "";
                long date = idxDate >= 0 ? cursor.getLong(idxDate) : 0L;

                JSObject item = new JSObject();
                item.put("id", id != null ? id : "");
                item.put("address", address != null ? address : "");
                item.put("body", body != null ? body : "");
                item.put("date", date);
                if (idxSubId >= 0 && !cursor.isNull(idxSubId)) {
                    int subId = cursor.getInt(idxSubId);
                    if (subId >= 0) {
                        item.put("subId", subId);
                    }
                }
                messages.put(item);
                count++;
            }
        } catch (Exception e) {
            call.reject("Failed reading SMS inbox: " + e.getMessage());
            return;
        } finally {
            if (cursor != null) {
                cursor.close();
            }
        }

        JSArray simsArray = new JSArray();
        if (getPermissionState("phoneState") == PermissionState.GRANTED) {
            try {
                SubscriptionManager sm = (SubscriptionManager) context.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE);
                if (sm != null) {
                    List<SubscriptionInfo> subs = sm.getActiveSubscriptionInfoList();
                    if (subs != null) {
                        for (SubscriptionInfo info : subs) {
                            JSObject simObj = new JSObject();
                            int slot = info.getSimSlotIndex();
                            CharSequence carrier = info.getCarrierName();
                            CharSequence display = info.getDisplayName();
                            String detail = (carrier != null && carrier.length() > 0)
                                ? carrier.toString().trim()
                                : (display != null ? display.toString().trim() : "");
                            String label = "SIM " + (slot + 1) + (detail.isEmpty() ? "" : " — " + detail);
                            simObj.put("accountId", String.valueOf(info.getSubscriptionId()));
                            simObj.put("subscriptionId", info.getSubscriptionId());
                            simObj.put("slotIndex", slot);
                            simObj.put("carrierName", detail);
                            simObj.put("label", label);
                            simsArray.put(simObj);
                        }
                    }
                }
            } catch (Exception ignored) {}
        }

        JSObject res = new JSObject();
        res.put("messages", messages);
        res.put("sims", simsArray);
        res.put("permissionDenied", false);
        call.resolve(res);
    }

    @PluginMethod
    public void resolveContacts(PluginCall call) {
        if (getPermissionState("contacts") != PermissionState.GRANTED) {
            requestPermissionForAlias("contacts", call, "resolveContactsPermCallback");
            return;
        }
        resolveContactsInternal(call);
    }

    @PermissionCallback
    private void resolveContactsPermCallback(PluginCall call) {
        if (getPermissionState("contacts") != PermissionState.GRANTED) {
            JSObject res = new JSObject();
            res.put("contacts", new JSObject());
            res.put("permissionDenied", true);
            call.resolve(res);
            return;
        }
        resolveContactsInternal(call);
    }

    private void resolveContactsInternal(PluginCall call) {
        JSArray numbers = call.getArray("numbers");
        JSObject map = new JSObject();
        if (numbers != null) {
            Context context = getContext();
            for (int i = 0; i < numbers.length(); i++) {
                try {
                    String num = numbers.getString(i);
                    if (num == null || num.trim().isEmpty()) continue;
                    Uri lookupUri = Uri.withAppendedPath(
                        ContactsContract.PhoneLookup.CONTENT_FILTER_URI,
                        Uri.encode(num.trim())
                    );
                    Cursor c = null;
                    try {
                        c = context.getContentResolver().query(
                            lookupUri,
                            new String[] { ContactsContract.PhoneLookup.DISPLAY_NAME },
                            null,
                            null,
                            null
                        );
                        if (c != null && c.moveToFirst()) {
                            String name = c.getString(0);
                            if (name != null && !name.trim().isEmpty()) {
                                map.put(num, name.trim());
                            }
                        }
                    } finally {
                        if (c != null) c.close();
                    }
                } catch (Exception ignored) {}
            }
        }
        JSObject res = new JSObject();
        res.put("contacts", map);
        res.put("permissionDenied", false);
        call.resolve(res);
    }

    @PluginMethod
    public void watchReply(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            call.reject("READ_SMS permission not granted.");
            return;
        }

        stopWatchers();

        int timeoutMs = Math.max(10000, Math.min(300000, call.getInt("timeoutMs", 180000)));
        String failSource = call.getString("failPattern", "");
        String okSource = call.getString("okPattern", "");
        String failTitle = call.getString("failTitle", "Sarrifku waa fashilmay");
        String okTitle = call.getString("okTitle", "Sarrifku waa guulaystay");
        String unknownTitle = call.getString("unknownTitle", "Fariinta Sarrifka");

        activeFailPattern = (failSource != null && !failSource.isEmpty())
            ? Pattern.compile(failSource, Pattern.CASE_INSENSITIVE)
            : null;
        activeOkPattern = (okSource != null && !okSource.isEmpty())
            ? Pattern.compile(okSource, Pattern.CASE_INSENSITIVE)
            : null;
        activeFailTitle = (failTitle != null && !failTitle.isEmpty()) ? failTitle : "Sarrifku waa fashilmay";
        activeOkTitle = (okTitle != null && !okTitle.isEmpty()) ? okTitle : "Sarrifku waa guulaystay";
        activeUnknownTitle = (unknownTitle != null && !unknownTitle.isEmpty()) ? unknownTitle : "Fariinta Sarrifka";

        snapshotMaxId = queryLatestInboxId();
        watching = true;

        smsObserver = new ContentObserver(watchHandler) {
            @Override
            public void onChange(boolean selfChange) {
                super.onChange(selfChange);
                checkForNewReply();
            }
        };

        try {
            getContext().getContentResolver().registerContentObserver(
                Uri.parse("content://sms"),
                true,
                smsObserver
            );
        } catch (Exception ignored) {}

        pollRunnable = new Runnable() {
            @Override
            public void run() {
                if (!watching) return;
                checkForNewReply();
                if (watching) {
                    watchHandler.postDelayed(this, 3000);
                }
            }
        };
        watchHandler.postDelayed(pollRunnable, 3000);

        timeoutRunnable = this::stopWatchers;
        watchHandler.postDelayed(timeoutRunnable, timeoutMs);

        JSObject res = new JSObject();
        res.put("started", true);
        call.resolve(res);
    }

    private long queryLatestInboxId() {
        Cursor c = null;
        try {
            c = getContext().getContentResolver().query(
                Telephony.Sms.Inbox.CONTENT_URI,
                new String[] { "_id" },
                null,
                null,
                "_id DESC"
            );
            if (c != null && c.moveToFirst()) {
                return c.getLong(0);
            }
        } catch (Exception ignored) {
        } finally {
            if (c != null) c.close();
        }
        return 0L;
    }

    private synchronized void checkForNewReply() {
        if (!watching) return;
        Cursor c = null;
        try {
            c = getContext().getContentResolver().query(
                Telephony.Sms.Inbox.CONTENT_URI,
                new String[] { "_id", "address", "body", "date" },
                "_id > ?",
                new String[] { String.valueOf(snapshotMaxId) },
                "_id ASC"
            );
            if (c != null) {
                while (c.moveToNext()) {
                    String body = c.getString(2);
                    if (body == null || body.trim().isEmpty()) {
                        continue;
                    }
                    String trimmed = body.trim();
                    if (trimmed.length() > 500) {
                        trimmed = trimmed.substring(0, 500);
                    }
                    String address = c.getString(1);
                    long date = c.getLong(3);

                    String status = "unknown";
                    String title = activeUnknownTitle;
                    // Always check FAIL pattern BEFORE OK pattern
                    if (activeFailPattern != null && activeFailPattern.matcher(trimmed).find()) {
                        status = "failed";
                        title = activeFailTitle;
                    } else if (activeOkPattern != null && activeOkPattern.matcher(trimmed).find()) {
                        status = "success";
                        title = activeOkTitle;
                    }

                    TspNotificationsPlugin.postNotification(
                        getContext(),
                        title,
                        trimmed,
                        (int) (System.currentTimeMillis() % 1000000)
                    );

                    JSObject payload = new JSObject();
                    payload.put("body", trimmed);
                    payload.put("address", address != null ? address : "");
                    payload.put("date", date);
                    payload.put("status", status);
                    payload.put("title", title);
                    notifyListeners("ussdReply", payload);

                    stopWatchers();
                    break;
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (c != null) c.close();
        }
    }

    private synchronized void stopWatchers() {
        watching = false;
        if (pollRunnable != null) {
            watchHandler.removeCallbacks(pollRunnable);
            pollRunnable = null;
        }
        if (timeoutRunnable != null) {
            watchHandler.removeCallbacks(timeoutRunnable);
            timeoutRunnable = null;
        }
        if (smsObserver != null) {
            try {
                getContext().getContentResolver().unregisterContentObserver(smsObserver);
            } catch (Exception ignored) {}
            smsObserver = null;
        }
    }

    @Override
    protected void handleOnDestroy() {
        stopWatchers();
        super.handleOnDestroy();
    }
}
