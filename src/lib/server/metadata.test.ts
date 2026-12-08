import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({ DATABASE_URL: 'file:local.db' }));

import { isNonFilmSubject } from './metadata';

describe('isNonFilmSubject', () => {
	it('rejects filmmakers, directors, actors, and birth-year biographies', () => {
		expect(
			isNonFilmSubject(
				'American filmmaker',
				'Christopher McQuarrie (born October 25, 1968) is an American filmmaker.'
			)
		).toBe(true);

		expect(
			isNonFilmSubject(
				'American film director and screenwriter',
				'Brad Bird is an American film director and animator.'
			)
		).toBe(true);
	});

	it('allows genuine film articles', () => {
		expect(
			isNonFilmSubject(
				'2011 American action spy film',
				'Mission: Impossible – Ghost Protocol is a 2011 American action spy film directed by Brad Bird.'
			)
		).toBe(false);
	});
});
