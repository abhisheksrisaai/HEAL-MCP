export const cases = [
  { id: 'login-break', fixture: 'shop-login', oldSelector: '.login-submit-btn', target: '#login-button', outcome: 'repairable' },
  { id: 'cart-break', fixture: 'shop-inventory', oldSelector: 'button.cart-add-btn', target: '.inventory_item:has-text("Sauce Labs Backpack") button', outcome: 'repairable' },
  { id: 'ambiguous', fixture: 'shop-inventory', oldSelector: 'button:has-text("Add to cart")', outcome: 'ambiguous' },
  { id: 'assertion', fixture: 'shop-login', oldSelector: '.login_logo', actual: 'Swag Labs', expected: 'Swag Labs 2.0', outcome: 'assertion_mismatch' },
  { id: 'placeholder', fixture: 'shop-login', oldSelector: 'input[placeholder="Enter your username"]', target: '#user-name', outcome: 'repairable' },
  { id: 'refactor', fixture: 'shop-login', oldSelector: '.button-wrapper > input', target: '#login-button', outcome: 'repairable' },
  { id: 'id-migration', fixture: 'shop-login', oldSelector: '#user-name-old', target: '#user-name', outcome: 'repairable' },
  { id: 'timing', fixture: 'shop-dashboard', oldSelector: '#promo-banner', advanceClockMs: 2_000, outcome: 'timing' },
] as const;
