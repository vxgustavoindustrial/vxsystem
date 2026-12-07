package com.vxindustrial.licensing;

import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Lifecycle gate. Call start/stop/close on the main thread.
 * The host must actually hide/stop all protected features on denial,
 * and must check isAllowed() before every protected operation.
 */
public final class VxLicenseGate implements AutoCloseable {
    public interface TokenProvider { String accessToken() throws Exception; }
    public interface Listener { void accessChanged(boolean allowed); }

    private final VxLicenseClient client;
    private final TokenProvider tokens;
    private final Listener listener;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private volatile long validUntil=0;
    private volatile boolean running=false;
    private boolean closed=false, checking=false, displayed=false;
    private long generation=0;
    private static final long POLL_MS=30000, TTL_MS=45000;

    public VxLicenseGate(VxLicenseClient client,TokenProvider tokens,Listener listener) {
        this.client=client; this.tokens=tokens; this.listener=listener;
    }
    public boolean isAllowed() {
        return running && SystemClock.elapsedRealtime()<validUntil;
    }
    private void emit(boolean allowed) {
        if(displayed!=allowed){displayed=allowed;listener.accessChanged(allowed);}
    }
    private final Runnable expire=()->{validUntil=0;emit(false);};
    private final Runnable check=new Runnable(){
        @Override public void run(){
            if(!running||checking)return;
            checking=true;
            final long g=generation;
            worker.execute(()->{
                boolean valid=false;
                try {valid=client.validate(tokens.accessToken());}catch(Exception ignored){}
                final boolean ok=valid;
                final long observedAt=SystemClock.elapsedRealtime();
                main.post(()->{
                    if(g!=generation||!running)return;
                    checking=false;
                    main.removeCallbacks(expire);
                    validUntil=ok?observedAt+TTL_MS:0;
                    boolean allowed=isAllowed();
                    emit(allowed);
                    if(allowed)main.postDelayed(expire,Math.max(0,validUntil-SystemClock.elapsedRealtime()));
                    main.postDelayed(this,POLL_MS);
                });
            });
        }
    };
    private void requireMain(){
        if(Looper.myLooper()!=Looper.getMainLooper())throw new IllegalStateException("Call from main thread");
    }
    /** Start locked; permit access only after successful server response. */
    public void start(){
        requireMain();
        if(closed)throw new IllegalStateException("Gate closed");
        stop(); running=true; main.post(check);
    }
    /** Use on logout, account switch, Activity pause, or loss of app focus. */
    public void stop(){
        requireMain();
        running=false; validUntil=0; generation++; checking=false;
        main.removeCallbacks(check);main.removeCallbacks(expire);
        displayed=false;listener.accessChanged(false);
    }
    /** Stop validation and release worker when host is destroyed. */
    @Override public void close(){
        requireMain();if(closed)return;stop();closed=true;worker.shutdownNow();
    }
}
