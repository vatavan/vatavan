import { test } from 'node:test';
import assert from 'node:assert/strict';
import { personalNote, noteParas } from '../project/supabase/functions/vatavan/note.ts';
import { emailHtml, emailText } from '../project/supabase/functions/vatavan/email.ts';

test('a personal note greets by first name, keeps paragraphs and bullets, and is signed Vatavan', () => {
  const { subject, email } = personalNote('Anjana', "Choosing a name for your family's website",
    "Many families pause here.\n\n- Your family or house name\n- Your village\n\nDon't overthink the **web address**.");
  const t = emailText(email);
  assert.equal(subject, "Choosing a name for your family's website");
  assert.match(t, /^Choosing a name for your family's website\.\n\nHello Anjana,/);
  assert.match(t, /• Your family or house name\n• Your village/);
  assert.match(t, /Don't overthink the web address\./);
  assert.match(t, /Continue on vatavan\.com: https:\/\/vatavan\.com\//);
  assert.match(t, /Warmly,\nVatavan · hello@vatavan\.com/);
  assert.match(emailHtml(email), /<b>web address<\/b>/);
});

test('typed HTML is shown as text, never run; no name means a plain hello; the button can be left out', () => {
  const { email } = personalNote(null, 'Hi', '<script>x</script> <a href="https://evil.example">click</a>', false);
  const html = emailHtml(email);
  assert.doesNotMatch(html, /<script>|<a href="https:\/\/evil/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(emailText(email), /Hello there,/);
  assert.equal(email.button, undefined);
  assert.deepEqual(noteParas('one\ntwo\n\n\nthree'), ['one<br>two', 'three']);
});
