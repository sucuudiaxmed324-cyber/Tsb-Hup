package app.tsp.mobile;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.telecom.PhoneAccount;
import android.telecom.PhoneAccountHandle;
import android.telecom.TelecomManager;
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

@CapacitorPlugin(
    name = "Ussd",
    permissions = {
        @Permission(alias = "phoneState", strings = { Manifest.permission.READ_PHONE_STATE }),
        @Permission(alias = "callPhone", strings = { Manifest.permission.CALL_PHONE })
    }
)
public class UssdPlugin extends Plugin {

    private static String encodeHandleId(PhoneAccountHandle handle) {
        return handle.getComponentName().flattenToString() + "|" + handle.getId();
    }

    @SuppressLint("MissingPermission")
    private PhoneAccountHandle findHandleByAccountId(TelecomManager telecomManager, String accountId) {
        if (telecomManager == null || accountId == null || accountId.isEmpty()) {
            return null;
        }
        List<PhoneAccountHandle> handles = telecomManager.getCallCapablePhoneAccounts();
        if (handles == null) return null;
        for (PhoneAccountHandle handle : handles) {
            if (encodeHandleId(handle).equals(accountId) || handle.getId().equals(accountId)) {
                return handle;
            }
        }
        return null;
    }

    @PluginMethod
    public void listSims(PluginCall call) {
        if (getPermissionState("phoneState") != PermissionState.GRANTED) {
            requestPermissionForAlias("phoneState", call, "listSimsPermCallback");
            return;
        }
        resolveSimList(call);
    }

    @PermissionCallback
    private void listSimsPermCallback(PluginCall call) {
        if (getPermissionState("phoneState") != PermissionState.GRANTED) {
            JSObject res = new JSObject();
            res.put("sims", new JSArray());
            res.put("permissionDenied", true);
            call.resolve(res);
            return;
        }
        resolveSimList(call);
    }

    @SuppressLint("MissingPermission")
    private void resolveSimList(PluginCall call) {
        JSArray simsArray = new JSArray();
        try {
            Context context = getContext();
            TelecomManager telecomManager = (TelecomManager) context.getSystemService(Context.TELECOM_SERVICE);
            SubscriptionManager subscriptionManager = (SubscriptionManager) context.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE);

            List<SubscriptionInfo> subInfos = null;
            try {
                if (subscriptionManager != null) {
                    subInfos = subscriptionManager.getActiveSubscriptionInfoList();
                }
            } catch (Exception ignored) {
                // Keep going even if SubscriptionManager fails
            }

            if (telecomManager != null) {
                List<PhoneAccountHandle> handles = telecomManager.getCallCapablePhoneAccounts();
                if (handles != null) {
                    int index = 0;
                    for (PhoneAccountHandle handle : handles) {
                        index++;
                        try {
                            String accountId = encodeHandleId(handle);
                            String label = null;
                            String carrierName = null;
                            Integer slotIndex = null;
                            Integer subscriptionId = null;

                            try {
                                PhoneAccount account = telecomManager.getPhoneAccount(handle);
                                if (account != null && account.getLabel() != null) {
                                    label = account.getLabel().toString().trim();
                                }
                            } catch (Exception ignored) {}

                            if (subInfos != null) {
                                for (SubscriptionInfo info : subInfos) {
                                    String subIdStr = String.valueOf(info.getSubscriptionId());
                                    String iccId = info.getIccId();
                                    boolean idMatches = handle.getId() != null && (
                                        handle.getId().equals(subIdStr) ||
                                        (iccId != null && !iccId.isEmpty() && handle.getId().contains(iccId))
                                    );
                                    if (idMatches || (subInfos.size() == handles.size() && info.getSimSlotIndex() == (index - 1))) {
                                        slotIndex = info.getSimSlotIndex();
                                        subscriptionId = info.getSubscriptionId();
                                        CharSequence carrierSeq = info.getCarrierName();
                                        CharSequence displaySeq = info.getDisplayName();
                                        if (carrierSeq != null && carrierSeq.length() > 0) {
                                            carrierName = carrierSeq.toString().trim();
                                        } else if (displaySeq != null && displaySeq.length() > 0) {
                                            carrierName = displaySeq.toString().trim();
                                        }
                                        break;
                                    }
                                }
                            }

                            StringBuilder labelBuilder = new StringBuilder();
                            if (slotIndex != null) {
                                labelBuilder.append("SIM ").append(slotIndex + 1);
                            } else {
                                labelBuilder.append("SIM ").append(index);
                            }

                            String bestDetail = (carrierName != null && !carrierName.isEmpty())
                                ? carrierName
                                : label;
                            if (bestDetail != null && !bestDetail.isEmpty()) {
                                labelBuilder.append(" — ").append(bestDetail);
                            }

                            JSObject item = new JSObject();
                            item.put("accountId", accountId);
                            item.put("label", labelBuilder.toString());
                            if (slotIndex != null) item.put("slotIndex", slotIndex);
                            if (carrierName != null) item.put("carrierName", carrierName);
                            if (subscriptionId != null) item.put("subscriptionId", subscriptionId);
                            simsArray.put(item);
                        } catch (Exception ignored) {
                            // Never let a single malformed PhoneAccount hide other SIMs
                        }
                    }
                }
            }

            JSObject res = new JSObject();
            res.put("sims", simsArray);
            res.put("permissionDenied", false);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("SIM list read failed: " + e.getMessage());
        }
    }

    @PluginMethod
    public void call(PluginCall call) {
        String code = call.getString("code", "").trim();
        if (code.isEmpty()) {
            call.reject("USSD code is required.");
            return;
        }

        if (getPermissionState("callPhone") != PermissionState.GRANTED) {
            requestPermissionForAlias("callPhone", call, "callPhonePermCallback");
            return;
        }

        executeUssdCall(call);
    }

    @PermissionCallback
    private void callPhonePermCallback(PluginCall call) {
        if (getPermissionState("callPhone") != PermissionState.GRANTED) {
            JSObject res = new JSObject();
            res.put("launched", false);
            res.put("permissionDenied", true);
            call.resolve(res);
            return;
        }
        executeUssdCall(call);
    }

    @SuppressLint("MissingPermission")
    private void executeUssdCall(PluginCall call) {
        String code = call.getString("code", "").trim();
        String explicitAccountId = call.getString("accountId", null);
        Context context = getContext();
        TelecomManager telecomManager = (TelecomManager) context.getSystemService(Context.TELECOM_SERVICE);

        PhoneAccountHandle selectedHandle = null;
        if (explicitAccountId != null && !explicitAccountId.trim().isEmpty()) {
            if (getPermissionState("phoneState") != PermissionState.GRANTED) {
                call.reject("Selected SIM account is unavailable without READ_PHONE_STATE permission.");
                return;
            }
            selectedHandle = findHandleByAccountId(telecomManager, explicitAccountId.trim());
            if (selectedHandle == null) {
                call.reject("Selected SIM account is unavailable or was removed.");
                return;
            }
        }

        Uri telUri = Uri.parse("tel:" + Uri.encode(code));
        Intent intent = new Intent(Intent.ACTION_CALL, telUri);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (selectedHandle != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            intent.putExtra(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, selectedHandle);
        }

        try {
            getActivity().startActivity(intent);
            JSObject res = new JSObject();
            res.put("launched", true);
            res.put("method", "ACTION_CALL");
            call.resolve(res);
        } catch (SecurityException secErr) {
            // Fallback to ACTION_DIAL while preserving EXTRA_PHONE_ACCOUNT_HANDLE
            try {
                Intent dialIntent = new Intent(Intent.ACTION_DIAL, telUri);
                dialIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (selectedHandle != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    dialIntent.putExtra(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, selectedHandle);
                }
                getActivity().startActivity(dialIntent);
                JSObject res = new JSObject();
                res.put("launched", true);
                res.put("method", "ACTION_DIAL");
                call.resolve(res);
            } catch (Exception dialErr) {
                call.reject("Failed to launch USSD call: " + dialErr.getMessage());
            }
        } catch (Exception err) {
            call.reject("Failed to launch USSD call: " + err.getMessage());
        }
    }
}
