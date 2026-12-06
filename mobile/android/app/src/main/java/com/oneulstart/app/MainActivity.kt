package com.oneulstart.app

import android.content.Intent
import android.os.Bundle
import com.getcapacitor.BridgeActivity
import com.oneulstart.app.device.OneulAppLock
import com.oneulstart.app.device.OneulDevicePlugin
import com.oneulstart.app.device.OneulShareIn
import com.oneulstart.app.push.OneulLinks
import com.oneulstart.app.push.OneulNotices
import com.oneulstart.app.push.OneulPushPlugin
import com.oneulstart.app.vault.OneulVaultPlugin
import com.oneulstart.app.widget.HomeWidgetProvider

/**
 * 앱 첫 화면 — 운영 사이트(https://oneulstart.com)를 그대로 연다(capacitor.config.json).
 * 우리 부품: 알림(OneulPush) · 휴대폰 금고(OneulVault) · 기기(OneulDevice — 앱 잠금 · 마이크). 알림 · 위젯을 누르면 그 주소(우리 사이트만, OneulLinks)를 연다.
 * 앱이 앞에 있는지를 알림 쪽에 알려 준다(앞에 있으면 메시지 알림을 띄우지 않음 — 명세 04 1-6).
 * 다른 앱에서 공유 받기(공유 시트 → 오늘창업): 받은 것을 기기에 두고(device/OneulShareIn) 대화 화면이 꺼낸다 — 보내지 않는다(lib/talk/share-in.ts).
 */
class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(OneulPushPlugin::class.java)
        registerPlugin(OneulVaultPlugin::class.java)
        registerPlugin(OneulDevicePlugin::class.java)
        super.onCreate(savedInstanceState)
        OneulAppLock.lock(this)
        OneulNotices.ensureChannels(this)
        HomeWidgetProvider.writeSnapshot(this)
        OneulShareIn.sweep(this)
        // 화면을 되살린 것(savedInstanceState 있음)이면 같은 공유를 다시 받지 않는다
        open(intent, restored = savedInstanceState != null)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        open(intent)
    }

    override fun onResume() { super.onResume(); OneulNotices.foreground = true; OneulAppLock.unlockIfNeeded(this) }
    override fun onPause() { OneulNotices.foreground = false; super.onPause() }
    /** 앱 잠금 — 뒤로 가면 가리고, 다시 앞으로 오면(onResume) 기기 잠금으로 확인한다 */
    override fun onStop() { OneulAppLock.lock(this); super.onStop() }

    /** 알림 · 위젯이 넘긴 주소 — 우리 사이트 주소와 oneulstart://chat 만 연다. 공유로 열렸으면 받은 것을 두고 대화 화면으로 */
    private fun open(intent: Intent?, restored: Boolean = false) {
        if (OneulShareIn.isShare(intent)) {
            if (!restored) OneulShareIn.receive(this, intent) { showTalk() }
            return
        }
        val target = OneulLinks.target(intent?.dataString) ?: return
        bridge?.webView?.post { bridge?.webView?.loadUrl(target) }
    }

    /** 공유 받은 것을 다 두었다 — 대화 화면이 떠 있으면 신호만(쓰던 글 그대로), 아니면 대화 화면을 연다(로그인 전이면 로그인 안내 → 로그인 뒤 대화 화면이 꺼냄) */
    private fun showTalk() {
        val web = bridge?.webView ?: return
        if (OneulShareIn.onTalk(web.url)) OneulShareIn.onArrived?.invoke() else OneulLinks.target(OneulLinks.CHAT)?.let { web.loadUrl(it) }
    }
}
