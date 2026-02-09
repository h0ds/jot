// Test script to debug Moonshot API response structure
// Run with: node test-moonshot.js

const MOONSHOT_API_KEY = process.env.MOONSHOT_API_KEY || 'YOUR_KEY_HERE';

async function testMoonshotAPI() {
  const endpoint = 'https://api.moonshot.ai/v1/chat/completions';
  
  const requestBody = {
    model: 'kimi-k2.5',
    messages: [
      { role: 'system', content: 'You are a helpful assistant.' },
      { role: 'user', content: 'Say "Hello, this is a test response!"' }
    ],
    temperature: 1.0,
    max_tokens: 100
  };

  console.log('=== REQUEST ===');
  console.log('Endpoint:', endpoint);
  console.log('Body:', JSON.stringify(requestBody, null, 2));
  console.log('');

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${MOONSHOT_API_KEY}`
      },
      body: JSON.stringify(requestBody)
    });

    console.log('=== RESPONSE ===');
    console.log('Status:', response.status);
    console.log('Status Text:', response.statusText);
    console.log('');

    const data = await response.json();
    
    console.log('=== FULL RESPONSE DATA ===');
    console.log(JSON.stringify(data, null, 2));
    console.log('');

    console.log('=== PARSING CHECK ===');
    console.log('data.choices exists:', !!data.choices);
    console.log('data.choices is array:', Array.isArray(data.choices));
    console.log('data.choices[0] exists:', !!data.choices?.[0]);
    console.log('data.choices[0].message exists:', !!data.choices?.[0]?.message);
    console.log('data.choices[0].message.content exists:', !!data.choices?.[0]?.message?.content);
    console.log('data.choices[0].message.content value:', data.choices?.[0]?.message?.content);
    console.log('');

    if (!data.choices?.[0]?.message?.content) {
      console.error('❌ NO CONTENT FOUND - This is the bug!');
      console.log('Checking alternative paths:');
      console.log('data.output:', data.output);
      console.log('data.result:', data.result);
      console.log('data.response:', data.response);
    } else {
      console.log('✅ Content found:', data.choices[0].message.content);
    }

  } catch (error) {
    console.error('=== ERROR ===');
    console.error(error.message);
    console.error(error.stack);
  }
}

testMoonshotAPI();
