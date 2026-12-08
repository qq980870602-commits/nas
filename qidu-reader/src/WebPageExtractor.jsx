import React, {useEffect, useRef, useState} from 'react';
import {Platform, View} from 'react-native';
import {WebView} from 'react-native-webview';
import {configureDynamicHtmlRenderer} from './web-extract.mjs';

// Hidden 1x1 native WebView that renders JS-driven chapter pages like a standard mobile browser
// whenever static HTML fetch returns an empty skeleton. Runs strictly serially to avoid HTTP 429.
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
    }, next.timeout || 14000);
  };

  useEffect(() => {
    if (Platform.OS === 'web') {
      configureDynamicHtmlRenderer(null);
      return;
    }
    configureDynamicHtmlRenderer((url, {waitSelector = '', timeout = 14000, userAgent = ''} = {}) => {
      return new Promise((resolve, reject) => {
        const entry = {id: Date.now() + '-' + Math.random(), url, waitSelector, timeout, userAgent, resolve, reject};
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

  const selectorJson = JSON.stringify(job.waitSelector || '');
  const injectedJS = `
    (function(){
      if (window.__zyExtractorStarted) return;
      window.__zyExtractorStarted = true;
      var sel = ${selectorJson};
      var tries = 0;
      var maxTries = 45;
      function send(payload){
        try { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(payload)); } catch(e){}
      }
      function check(){
        tries++;
        try {
          var ready = false;
          if (sel) {
            var nodes = document.querySelectorAll(sel);
            var textLen = 0;
            for (var i = 0; i < nodes.length; i++) {
              textLen += (nodes[i].innerText || nodes[i].textContent || '').trim().length;
            }
            if (nodes.length > 0 && textLen > 20) ready = true;
          } else if (document.readyState === 'complete') {
            ready = true;
          }
          if (ready || tries >= maxTries) {
            send({ok: true, html: document.documentElement ? document.documentElement.outerHTML : ''});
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
        source={{uri: job.url}}
        userAgent={job.userAgent || undefined}
        javaScriptEnabled
        domStorageEnabled
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        injectedJavaScript={injectedJS}
        onMessage={event => {
          try {
            const msg = JSON.parse(event.nativeEvent.data);
            if (msg?.ok && typeof msg.html === 'string') finishJob(true, msg.html);
          } catch {}
        }}
        onHttpError={event => {
          const code = event?.nativeEvent?.statusCode;
          if (code === 429) finishJob(false, new Error('站点请求过于频繁（HTTP 429），请稍等几秒再试'));
          else if (code >= 400) finishJob(false, new Error('请求失败 HTTP ' + code));
        }}
        onError={event => {
          finishJob(false, new Error(event?.nativeEvent?.description || '网页加载失败'));
        }}
      />
    </View>
  );
}
