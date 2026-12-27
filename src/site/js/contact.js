// The contact form, sent through EmailJS. The address is always shown beside it in case sending fails.

const PUBLIC_KEY = 'ljRuYHIi2RUyNpQw_';
const SERVICE = 'service_bfqua93';
const TEMPLATE = 'template_ur0538l';
const TO = 'banneheka.cp@gmail.com';

export function initContact() {
  const form = document.getElementById('contact-form');
  if (!form) return;
  const status = form.querySelector('.form__status');
  const button = form.querySelector('.send');
  const label = button.querySelector('span');
  const fields = ['from_name', 'from_email', 'subject', 'message'].map((n) => form.elements[n]);
  let ready = false;

  const say = (text, state) => {
    status.textContent = text;
    if (state) status.dataset.state = state; else delete status.dataset.state;
  };

  function valid() {
    let first = null;
    for (const field of fields) {
      const value = field.value.trim();
      const wrong = !value || (field.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value));
      field.classList.toggle('is-wrong', wrong);
      field.setAttribute('aria-invalid', String(wrong));
      if (wrong && !first) first = field;
    }
    if (first) { first.focus(); say('Please fill in every field, with a working email address.', 'error'); }
    return !first;
  }

  for (const field of fields) field.addEventListener('input', () => { field.classList.remove('is-wrong'); field.removeAttribute('aria-invalid'); });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (button.disabled || !valid()) return;
    const data = Object.fromEntries(fields.map((f) => [f.name, f.value.trim()]));
    data.to_email = TO;

    const { emailjs } = window;
    if (!emailjs) {
      // The sending service did not load: hand the message to the visitor's own mail program instead.
      location.href = `mailto:${TO}?subject=${encodeURIComponent(data.subject)}&body=${encodeURIComponent(`${data.message}\n\n${data.from_name}\n${data.from_email}`)}`;
      say(`Opening your mail program. Or write to ${TO}.`);
      return;
    }

    button.disabled = true;
    label.textContent = 'Sending';
    say('');
    try {
      if (!ready) { emailjs.init(PUBLIC_KEY); ready = true; }
      await emailjs.send(SERVICE, TEMPLATE, data);
      form.reset();
      say('Sent. Thank you, I will get back to you soon.', 'sent');
    } catch {
      say(`It did not send. Please write to ${TO}.`, 'error');
    } finally {
      button.disabled = false;
      label.textContent = 'Send message';
    }
  });
}
