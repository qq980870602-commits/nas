import React, {useEffect, useRef, useState} from 'react';
import {Platform, View} from 'react-native';
import {WebView} from 'react-native-webview';
import {configureDynamicHtmlRenderer, createCloudflareChallengeError, isCloudflareChallengeHtml} from './web-extract.mjs';

// Hidden 1x1 native WebView that renders JS-driven or user-verified book pages using the system's
// real browser cookie jar. Strictly refuses to bypass Cloudflare challenges: if a challenge page is
// encountered, it immediately aborts with CLOUDFLARE_CHALLENGE so the user can verify in a visible UI.
export default function WebPageExtractor() {
  const [job, setJob] = useState(null);
  const queueRef = useRef([]);
  const activeRef = useRef(null);
  const timerRef = useRef(null);

  const finishJob = (ok, value) => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    const current = activeRef.current;
    activeRef.current = null;
    setJob(null);
    if (current) {
      if (ok) current.resolve(value);
      else current.reject(value);
    }
    if (queueRef.current.length > 0) {
      const next = queueRef.current.shift();
      startJob(next);
    }
  };

  const startJob = next => {
    activeRef.current = next;
    setJob(next);
    timerRef.current = setTimeout(() => {
      finishJob(false, new Error('页面动态渲染超时，请稍后重试'));
    }, next.timeout || 15000);
  };

  useEffect(() => {
    if (Platform.OS === 'web') {
      configureDynamicHtmlRenderer(null);
      return;
    }
    configureDynamicHtmlRenderer((url, {
      waitSelector = '',
      timeout = 15000,
      userAgent = '',
      method = 'GET',
      body = '',
      headers = {}
    } = {}) => {
      return new Promise((resolve, reject) => {
        const entry = {
          id: Date.now() + '-' + Math.random(),
          url,
          waitSelector,
          timeout,
          userAgent,
          method: String(method || 'GET').toUpperCase(),
          body: body ? String(body) : '',
          headers: headers && typeof headers === 'object' ? headers : {},
          resolve,
          reject
        };
        if (activeRef.current) queueRef.current.push(entry);
        else startJob(entry);
      });
    });
    return () => {
      configureDynamicHtmlRenderer(null);
      if (timerRef.current) clearTimeout(timerRef.current);
      if (activeRef.current) activeRef.current.reject(new Error('渲染已取消'));
      queueRef.current.forEach(item => item.reject(new Error('渲染已取消')));
      queueRef.current = [];
      activeRef.current = null;
    };
  }, []);

  if (Platform.OS === 'web' || !job) return null;

  const isPost = job.method === 'POST';
  let loadUri = job.url;
  if (isPost) {
    try { loadUri = new URL(job.url).origin + '/'; } catch { loadUri = job.url; }
  }

  const selectorJson = JSON.stringify(job.waitSelector || '');
  const targetUrlJson = JSON.stringify(job.url || '');
  const postBodyJson = JSON.stringify(job.body || '');
  const postContentTypeJson = JSON.stringify(
    job.headers?.['Content-Type'] || job.headers?.['content-type'] || 'application/x-www-form-urlencoded'
  );

  const injectedJS = isPost
    ? `
    (function(){
      if (window.__zyExtractorStarted) return;
      window.__zyExtractorStarted = true;
      function send(payload){
        try { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(payload)); } catch(e){}
      }
      function isChallenge(html, title){
        var s = String(html || '') + ' ' + String(title || '');
        return /challenges\\.cloudflare\\.com|cf_chl_opt|cf-challenge|cf-turnstile|Checking your browser before accessing|Just a moment|Attention Required!?\\s*\\|\\s*Cloudflare/i.test(s);
      }
      function runPost(){
        try {
          var docHtml = document.documentElement ? document.documentElement.outerHTML : '';
          if (isChallenge(docHtml, document.title)) {
            send({ok: false, cloudflare: true, status: 403, url: ${targetUrlJson}});
            return;
          }
          fetch(${targetUrlJson}, {
            method: 'POST',
            credentials: 'include',
            headers: {'Content-Type': ${postContentTypeJson}},
            body: ${postBodyJson}
          }).then(function(resp){
            var status = resp.status;
            var finalUrl = resp.url || ${targetUrlJson};
            var ct = resp.headers && resp.headers.get ? (resp.headers.get('content-type') || '') : '';
            return resp.arrayBuffer().then(function(buf){
              var bytes = new Uint8Array(buf);
              var head = '';
              for (var i = 0; i < Math.min(bytes.length, 1024); i++) head += bytes[i] < 128 ? String.fromCharCode(bytes[i]) : ' ';
              var isGbk = /charset\\s*=\\s*['"]?(?:gbk|gb2312|gb18030)/i.test(ct + ' ' + head);
              var text = '';
              try { text = new TextDecoder(isGbk ? 'gb18030' : 'utf-8').decode(bytes); } catch(e) { text = new TextDecoder('utf-8').decode(bytes); }
              if ((status === 403 || status === 503) && isChallenge(text, '')) {
                send({ok: false, cloudflare: true, status: status, url: finalUrl});
                return;
              }
              if (status >= 400) {
                send({ok: false, error: '请求失败 HTTP ' + status, status: status});
                return;
              }
              send({ok: true, html: text, finalUrl: finalUrl});
            });
          }).catch(function(err){
            send({ok: false, error: String(err && err.message ? err.message : err)});
          });
        } catch(e) {
          send({ok: false, error: String(e && e.message ? e.message : e)});
        }
      }
      setTimeout(runPost, 250);
    })();
    true;
    `
    : `
    (function(){
      if (window.__zyExtractorStarted) return;
      window.__zyExtractorStarted = true;
      var sel = ${selectorJson};
      var tries = 0;
      var maxTries = 45;
      function send(payload){
        try { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(payload)); } catch(e){}
      }
      function isChallenge(html, title){
        var s = String(html || '') + ' ' + String(title || '');
        return /challenges\\.cloudflare\\.com|cf_chl_opt|cf-challenge|cf-turnstile|Checking your browser before accessing|Just a moment|Attention Required!?\\s*\\|\\s*Cloudflare/i.test(s);
      }
      function check(){
        tries++;
        try {
          var html = document.documentElement ? document.documentElement.outerHTML : '';
          if (isChallenge(html, document.title)) {
            send({ok: false, cloudflare: true, status: 403, url: location.href || ${targetUrlJson}});
            return;
          }
          var ready = false;
          if (sel) {
            var nodes = [];
            try { nodes = document.querySelectorAll(sel); } catch (selErr) { sel = ''; }
            var textLen = 0;
            for (var i = 0; i < nodes.length; i++) {
              textLen += (nodes[i].innerText || nodes[i].textContent || '').trim().length;
            }
            if (nodes.length > 0 && textLen > 20) ready = true;
          }
          if (!sel && document.readyState === 'complete') {
            ready = true;
          }
          if (ready || tries >= maxTries) {
            send({ok: true, html: html, finalUrl: location.href || ${targetUrlJson}});
            return;
          }
        } catch (e) {}
        setTimeout(check, 220);
      }
      setTimeout(check, 300);
    })();
    true;
  `;

  return (
    <View pointerEvents="none" style={{position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden'}}>
      <WebView
        key={job.id}
        source={{uri: loadUri}}
        originWhitelist={['*']}
        userAgent={job.userAgent || undefined}
        javaScriptEnabled
        domStorageEnabled
        cacheEnabled
        useSharedProcessPool
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        contentMode="mobile"
        injectedJavaScript={injectedJS}
        onMessage={event => {
          try {
            const msg = JSON.parse(event.nativeEvent.data);
            if (msg?.cloudflare) {
              finishJob(false, createCloudflareChallengeError(msg.url || job.url, msg.status || 403));
              return;
            }
            if (msg?.ok && typeof msg.html === 'string') {
              if (isCloudflareChallengeHtml(msg.html)) {
                finishJob(false, createCloudflareChallengeError(msg.finalUrl || job.url, 403));
                return;
              }
              finishJob(true, {html: msg.html, finalUrl: msg.finalUrl || job.url});
              return;
            }
            if (msg && msg.ok === false) {
              finishJob(false, new Error(msg.error || '页面加载失败'));
            }
          } catch {}
        }}
        onHttpError={event => {
          const code = event?.nativeEvent?.statusCode;
          const errUrl = event?.nativeEvent?.url || job.url;
          if (code === 429) {
            finishJob(false, new Error('站点请求过于频繁（HTTP 429），请稍等几秒再试'));
          } else if (code === 403 || code === 503) {
            finishJob(false, createCloudflareChallengeError(errUrl, code));
          } else if (code >= 400) {
            finishJob(false, new Error('请求失败 HTTP ' + code));
          }
        }}
        onError={event => {
          finishJob(false, new Error(event?.nativeEvent?.description || '网页加载失败'));
        }}
      />
    </View>
  );
}
