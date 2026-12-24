import { expect, it } from 'vitest';
import { passwordProblem } from './password';

it.each(['', 'short1', 'onlyletters', '12345678', '        ', 'Password123', 'qwerty123', 'admin@1234', 'aaaaaaa1', 'P@ssw0rd1', 'sivesh2026', 'a1'.repeat(101)])(
  'refuses %s', (password) => expect(passwordProblem(password, 'Sivesh@shop.in')).not.toBeNull()
);
it.each(['blue sofa 42', 'Kochi-monsoon-7', 'testament 9 lives', 'മഴക്കാലം 2026'])(
  'accepts %s', (password) => expect(passwordProblem(password, 'sivesh@shop.in')).toBeNull()
);
