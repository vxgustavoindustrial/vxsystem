package com.vxindustrial.licensing;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import org.json.JSONObject;
import org.json.JSONTokener;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;

/** Android API 23+. Blocking methods: invoke on a worker thread, not UI.
 * The host obtains and refreshes the customer's Supabase access token.
 * No service-role credential belongs in the APK.
 */
public final class VxLicenseClient {
    private final String endpoint, publicKey, product, alias;
    private final SharedPreferences prefs;
    private static final String STORE = "vx_license";
    private static final String KEYSTORE = "AndroidKeyStore";

    public VxLicenseClient(Context context, String supabaseUrl, String publicKey, String product) throws Exception {
        URL u = new URL(supabaseUrl);
        if (!"https".equals(u.getProtocol()) || u.getUserInfo()!=null ||
            u.getQuery()!=null || u.getRef()!=null || !(u.getPath().isEmpty() || "/".equals(u.getPath())))
            throw new IllegalArgumentException("Expected HTTPS project origin");
        if (publicKey==null || publicKey.isEmpty() || product==null || product.trim().isEmpty() || product.length()>120)
            throw new IllegalArgumentException("Missing public configuration");
        this.endpoint = supabaseUrl.replaceAll("/+$","") + "/rest/v1/rpc/";
        this.publicKey = publicKey;
        this.product = product;
        String scope = Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(
            (supabaseUrl.replaceAll("/+$","")+"|"+product).getBytes(StandardCharsets.UTF_8)), Base64.URL_SAFE|Base64.NO_WRAP|Base64.NO_PADDING);
        this.alias = "vx_license_"+scope;
        this.prefs = context.getApplicationContext().getSharedPreferences(STORE+"_"+scope, Context.MODE_PRIVATE);
    }
    private SecretKey secretKey() throws Exception {
        KeyStore store=KeyStore.getInstance(KEYSTORE); store.load(null);
        java.security.Key existing=store.getKey(alias,null);
        if(existing instanceof SecretKey) return (SecretKey)existing;
        KeyGenerator gen=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,KEYSTORE);
        gen.init(new KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).build());
        return gen.generateKey();
    }
    private String read(String name) throws Exception {
        String stored=prefs.getString(name,null);
        if(stored==null) return null;
        String[] parts=stored.split(":",2);
        if(parts.length!=2) throw new IllegalStateException("Invalid protected state");
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE,secretKey(),new GCMParameterSpec(128,Base64.decode(parts[0],Base64.NO_WRAP)));
        c.updateAAD(name.getBytes(StandardCharsets.UTF_8));
        return new String(c.doFinal(Base64.decode(parts[1],Base64.NO_WRAP)),StandardCharsets.UTF_8);
    }
    private void save(String name,String value) throws Exception {
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.ENCRYPT_MODE,secretKey());
        c.updateAAD(name.getBytes(StandardCharsets.UTF_8));
        String encoded=Base64.encodeToString(c.getIV(),Base64.NO_WRAP)+":"+Base64.encodeToString(c.doFinal(value.getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP);
        if(!prefs.edit().putString(name,encoded).commit()) throw new IllegalStateException("Protected state not saved");
    }
    private String installationSecret() throws Exception {
        String id=read("installation");
        if(id!=null) return id;
        byte[] random=new byte[32]; new SecureRandom().nextBytes(random);
        id=Base64.encodeToString(random,Base64.URL_SAFE|Base64.NO_WRAP|Base64.NO_PADDING);
        save("installation",id); return id;
    }
    private Object rpc(String function, String accessToken, JSONObject params) throws Exception {
        if(accessToken==null || accessToken.trim().isEmpty()) throw new SecurityException("Authentication required");
        HttpsURLConnection connection=(HttpsURLConnection)new URL(endpoint+function).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(10000); connection.setReadTimeout(10000);
            connection.setRequestMethod("POST"); connection.setDoOutput(true);
            connection.setRequestProperty("apikey",publicKey);
            connection.setRequestProperty("Authorization","Bearer "+accessToken);
            connection.setRequestProperty("Content-Type","application/json");
            connection.setRequestProperty("Accept","application/json");
            byte[] bytes=params.toString().getBytes(StandardCharsets.UTF_8);
            connection.setFixedLengthStreamingMode(bytes.length);
            try(java.io.OutputStream out=connection.getOutputStream()){out.write(bytes);}
            int status=connection.getResponseCode();
            // Do not propagate response bodies or secrets to logs.
            if(status<200 || status>=300) throw new SecurityException("License request rejected: HTTP "+status);
            try(InputStream in=connection.getInputStream(); ByteArrayOutputStream buffer=new ByteArrayOutputStream()){
                byte[] chunk=new byte[1024]; int n; int total=0;
                while((n=in.read(chunk))!=-1){total+=n;if(total>4096)throw new IllegalStateException("Unexpected response size");buffer.write(chunk,0,n);}
                JSONTokener parser=new JSONTokener(new String(buffer.toByteArray(),StandardCharsets.UTF_8));
                Object value=parser.nextValue();
                if(parser.nextClean()!=0)throw new IllegalStateException("Unexpected response");
                return value;
            }
        } finally { connection.disconnect(); }
    }
    /** Registers the installation. This alone never authorizes a protected scene. */
    public synchronized void activate(String accessToken,String licenseKey,String label) throws Exception {
        if(licenseKey==null || !licenseKey.trim().matches("VX-[0-9a-f]{64}") || label==null || label.trim().isEmpty() || label.trim().length()>120)
            throw new IllegalArgumentException("Invalid activation data");
        JSONObject body=new JSONObject().put("p_key",licenseKey.trim()).put("p_device",installationSecret())
            .put("p_label",label.trim()).put("p_product",product);
        Object response=rpc("vx_activate_app_license",accessToken,body);
        if(!(response instanceof String))throw new SecurityException("Invalid activation response");
        String id=UUID.fromString((String)response).toString();
        save("device_id",id);
    }
    /** Fail closed: false for denied, expired, offline, corrupt state or invalid token. */
    public synchronized boolean validate(String accessToken) {
        try {
            String id=read("device_id");
            String device=read("installation");
            if(id==null || device==null) return false;
            JSONObject body=new JSONObject().put("p_device_id",UUID.fromString(id).toString())
                .put("p_device",device).put("p_product",product);
            return Boolean.TRUE.equals(rpc("vx_validate_app_license",accessToken,body));
        } catch(Exception ignored){return false;}
    }
    /** Does not revoke the device on the server. Admin can release its seat in the portal. */
    public synchronized void clearActivation() {
        prefs.edit().remove("device_id").commit();
    }
}
