/* إعدادات النشر — سيبها فاضية لحد ما نوصّل مزوّد الإشعارات.
   مثال (Cloudflare Worker + Web Push):
   window.LAWHA_CONFIG = {
     pushEndpoint: 'https://lawha-push.<account>.workers.dev/subscribe',
     vapidPublicKey: '<VAPID public key>'
   };
   لو استخدمت OneSignal: حط الـ App ID هنا واستخدمه في السكربت بتاعهم. */
window.LAWHA_CONFIG = window.LAWHA_CONFIG || { pushEndpoint: '', vapidPublicKey: '', oneSignalAppId: '' };
