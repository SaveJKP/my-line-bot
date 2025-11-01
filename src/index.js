// Map เก็บ count per userId และ timestamp
const userRateLimitMap = new Map();
const MAX_REQUESTS_PER_MINUTE = 30;

export default {
  async fetch(request, env, ctx) {
    if (request.method !== 'POST') {
      return new Response('Method\nNot Allowed', { status: 405 });
    }

    const url = new URL(request.url);
    if (url.pathname !== '/webhook') {
      return new Response('Not Found', { status: 404 });
    }

    const body = await request.clone().text();
    const signature = request.headers.get('x-line-signature');

    const isValid = await validateSignature(body, env.CHANNEL_SECRET, signature);
    if (!isValid) return new Response('Invalid signature', { status: 401 });

    const data = JSON.parse(body);
    const events = data.events || [];

    for (const event of events) {
      const userId = event.source?.userId;
      if (!userId) continue;

      const allowed = checkRateLimit(userId);
      if (!allowed) {
        console.warn(`Rate limit exceeded for user ${userId}`);
        continue; // skip event
      }

      try {
        await handleEvent(event, env.CHANNEL_ACCESS_TOKEN);
      } catch (err) {
        console.error('Event processing error:', err);
      }
    }

    return new Response('OK', { status: 200 });
  },
};

// ========================================
// Rate Limit per userId (in-memory Map)
function checkRateLimit(userId) {
  const now = Date.now();
  const data = userRateLimitMap.get(userId) || { count: 0, timestamp: now };

  // ถ้าเกิน 1 นาที reset
  if (now - data.timestamp > 60_000) {
    data.count = 1;
    data.timestamp = now;
    userRateLimitMap.set(userId, data);
    return true;
  }

  if (data.count >= MAX_REQUESTS_PER_MINUTE) {
    return false; // rate limit exceeded
  }

  data.count++;
  userRateLimitMap.set(userId, data);
  return true;
}

// ========================================
// Event router
async function handleEvent(event, accessToken) {
  const replyToken = event.replyToken;
  if (event.type === 'follow') {
    await sendWelcomeFlex(replyToken, event.source.userId, accessToken);
  } else if (event.type === 'message' && event.message?.text) {
    const msg = event.message.text.trim();
    if (['เริ่มต้น', 'start','เริ่ม','สมาชิก'].includes(msg)) {
      await sendWelcomeFlex(replyToken, event.source.userId, accessToken);
    } else if (msg === 'สวัสดี') {
      await replyMessage(replyToken, 'สวัสดีครับ! ยินดีให้บริการ 😊', accessToken);
    } else if (msg === 'ดูเมนูบริการ') {
      await replyMessage(replyToken, '📋 เมนูบริการ(พิมพ์ตามหัวข้อที่ต้องการ):\n1. กิจกรรม\n2. สมาชิก\n3. ข่าวสาร\n\nสามารถติดต่อโดยตรงได้ที่\nEmail:\npsu.utirise@gmail.com\nFacebook: The UtiRise\nเบอร์โทร: 0993987024', accessToken);
	} else if (['ข่าวสาร','กิจกรรม'].includes(msg)) {
      await replyMessage(replyToken, 'กำลังปรับปรุง', accessToken);
    } else {
      await replyMessage(replyToken, `คุณพิมพ์ว่า: ${msg}`, accessToken);
    }
  }
}

// ========================================
// Text reply
async function replyMessage(replyToken, text, accessToken) {
  const payload = { replyToken, messages: [{ type: 'text', text }] };
  await fetch('https://api.line.me/v2/bot/message/reply', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
}

async function sendWelcomeFlex(replyToken, userId, accessToken, userData = null) {
  if (!userData) {
    userData = {
      isRegistered: false,
      fullName: 'ผู้ใช้ใหม่',
      title: 'บุคคลทั่วไป',
      organization: 'ยังไม่ได้ลงทะเบียน'
    };
  }

  const buttonLabel = userData.isRegistered ? "ดูข้อมูลสมาชิก" : "ลงทะเบียนสมาชิก";
  const buttonColor = userData.isRegistered ? "#63B4FF" : "#1E90FF";
  const buttonActionType = userData.isRegistered ? "message" : "uri";
  const buttonTextOrUri = userData.isRegistered ? "แสดงข้อมูลสมาชิก" : "https://example.com/register";

  const iconLetter = userData.fullName.charAt(0);
  const detailText = `${userData.title} — ${userData.organization}`;

  const flexMessage = {
    type: 'bubble',
    size: 'giga',
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'md',
      contents: [
        {
          type: 'box',
          layout: 'vertical',
          contents: [
            { type: 'text', text: '👋 ยินดีต้อนรับสู่ The UtiRise', weight: 'bold', size: 'xl', color: '#1E90FF', wrap: true },
            { type: 'text', text: 'แพลตฟอร์มเชื่อมโยงนักวิจัย มหาวิทยาลัย และภาคเอกชน เพื่อผลักดันผลงานสู่การใช้ประโยชน์จริง 🌱', size: 'md', wrap: true }
          ]
        },
        {
          type: 'box',
          layout: 'horizontal',
          spacing: 'sm',
          contents: [
            {
              type: 'button',
              action: {
                type: buttonActionType,
                label: buttonLabel,
                ...(buttonActionType === 'uri' ? { uri: buttonTextOrUri } : { text: buttonTextOrUri })
              },
              style: 'primary',
              color: buttonColor,
              flex: 2,          // ปุ่มข้อความยาว flex มากกว่า
              height: 'sm',
              adjustMode: 'shrink-to-fit' // ให้ข้อความยาวเต็มปุ่ม
            },
            {
              type: 'button',
              action: { type: 'message', label: 'ดูเมนูบริการ', text: 'ดูเมนูบริการ' },
              style: 'secondary',
              color: '#EFEFEF',
              flex: 1,
              height: 'sm',
              adjustMode: 'shrink-to-fit' // ปรับข้อความให้เต็มปุ่มด้วย
            }
          ]
        },
        {
          type: 'box',
          layout: 'horizontal',
          margin: 'lg',
          spacing: 'sm',
          contents: [
            {
              type: 'box',
              layout: 'vertical',
              contents: [{ type: 'text', text: iconLetter, size: 'xl', weight: 'bold', color: '#FFFFFF', wrap: true }],
              backgroundColor: '#1E90FF',
              cornerRadius: 'xxl',
              width: '48px',
              height: '48px',
              justifyContent: 'center',
              alignItems: 'center'
            },
            {
              type: 'box',
              layout: 'vertical',
              flex: 4,
              paddingStart: 'md',
              contents: [
                { type: 'text', text: userData.fullName, weight: 'bold', size: 'md', wrap: true },
                { type: 'text', text: detailText, size: 'sm', color: '#AAAAAA', wrap: true }
              ]
            }
          ]
        }
      ]
    }
  };

  const payload = {
    replyToken,
    messages: [{ type: 'flex', altText: 'ยินดีต้อนรับสู่ The UtiRise', contents: flexMessage }]
  };

  await fetch('https://api.line.me/v2/bot/message/reply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(payload),
  });
}

// ========================================
// Signature validation
async function validateSignature(body, secret, signature) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signed = await crypto.subtle.sign('HMAC', key, encoder.encode(body));
  const base64Signature = btoa(String.fromCharCode(...new Uint8Array(signed)));
  return base64Signature === signature;
}
