const backpack = 'Backpack';
const bikeLight = 'Bike light';
const login = 'Account';
const add = 'Add to cart';
const signIn = 'Sign in';
const button = (id, scope, name, hidden = false) => ({ id, scope, name, hidden });
const target = (scope, name) => ({ role: 'button', scope, name });

export const cases = [
  { id: 'cart-decoy-first', old: '#add-backpack', target: target(backpack, add), expected: 'backpack-add', buttons: [button('add-backpack-bike', bikeLight, add), button('backpack-add', backpack, add)] },
  { id: 'cart-target-first', old: '#add-backpack', target: target(backpack, add), expected: 'backpack-add', buttons: [button('backpack-add', backpack, add), button('add-backpack-bike', bikeLight, add)] },
  { id: 'cart-id-renamed', old: '#add-backpack', target: target(backpack, add), expected: 'add-backpack-v2', buttons: [button('add-backpack-v2', backpack, add)] },
  { id: 'login-id-renamed', old: '#login-submit', target: target(login, signIn), expected: 'login-submit-v2', buttons: [button('login-submit-v2', login, signIn)] },
  { id: 'login-decoy', old: '#login-submit', target: target(login, signIn), expected: 'account-enter', buttons: [button('login-submit-demo', 'Demo account', signIn), button('account-enter', login, signIn)] },
  { id: 'target-removed', old: '#add-backpack', target: target(backpack, add), expected: null, buttons: [button('add-backpack-bike', bikeLight, add)] },
  { id: 'duplicate-target', old: '#login-submit', target: target(login, signIn), expected: null, buttons: [button('login-submit-v2', login, signIn), button('login-secondary', login, signIn)] },
  { id: 'hidden-target', old: '#add-backpack', target: target(backpack, add), expected: null, buttons: [button('add-backpack-v2', backpack, add, true), button('bike-add', bikeLight, add)] },
  { id: 'no-prior-identity', old: '#login-submit', target: target(login, signIn), hasBaseline: false, expected: 'login-submit-v2', buttons: [button('login-submit-v2', login, signIn)] },
  { id: 'label-and-scope-changed', old: '#login-submit', target: target(login, signIn), expected: 'login-submit-v2', buttons: [button('login-submit-v2', 'Member area', 'Enter')] },
];

export function renderFixture(buttons) {
  return `<output>0</output>${buttons.map(({ id, scope, name, hidden }) => `
    <section><span>${scope}</span><button id="${id}" ${hidden ? 'hidden' : ''}>${name}</button></section>`).join('')}
    <script>
      for (const button of document.querySelectorAll('button')) {
        button.addEventListener('click', () => {
          document.querySelector('output').textContent = '1';
          document.body.dataset.clicked = button.id;
        });
      }
    </script>`;
}
