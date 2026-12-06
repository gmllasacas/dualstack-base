import { ConfigService } from '@nestjs/config';
import { ERROR_CODES } from '../constants/error-codes.js';
import type { AppEnv } from '../../config/env.validation.js';
import { I18nService } from './i18n.service.js';

function makeI18n(locale?: 'en' | 'es'): I18nService {
  if (!locale) {
    return new I18nService();
  }
  const config = new ConfigService({ APP_LOCALE: locale }) as ConfigService<
    AppEnv,
    true
  >;
  return new I18nService(config);
}

describe('I18nService', () => {
  it('defaults to es when APP_LOCALE is omitted', () => {
    const i18n = makeI18n();
    expect(i18n.getLocale()).toBe('es');
    expect(i18n.translate('errors.validationFailed')).toBe(
      'Los datos proporcionados no son válidos.',
    );
    expect(i18n.translate('statuses.user.active')).toBe('Activo');
  });

  it('translates errors and statuses in en when configured', () => {
    const i18n = makeI18n('en');
    expect(i18n.getLocale()).toBe('en');
    expect(i18n.translate('errors.validationFailed')).toBe(
      'The given data was invalid.',
    );
    expect(i18n.translate('statuses.user.active')).toBe('Active');
  });

  it('translates errors, validation rules, and statuses in es', () => {
    const i18n = makeI18n('es');
    expect(i18n.getLocale()).toBe('es');
    expect(i18n.translate('errors.notFound')).toBe('Recurso no encontrado.');
    expect(i18n.translate('statuses.user.active')).toBe('Activo');
    expect(
      i18n.translateValidationConstraint(
        'isIn',
        'entityType',
        'i18n:validation.invalidEntityType',
      ),
    ).toBe('entityType debe ser uno de: user, client, report_export');
    expect(
      i18n.translateValidationConstraint('isEmail', 'email', 'email must be an email'),
    ).toBe('email debe ser un correo electrónico válido');
  });

  it('translates generic Nest error messages while preserving custom ones', () => {
    const i18n = makeI18n('es');
    expect(i18n.translateErrorMessage(ERROR_CODES.NOT_FOUND, 'Cannot GET /foo')).toBe(
      'Recurso no encontrado.',
    );
    expect(
      i18n.translateErrorMessage(ERROR_CODES.CONFLICT, 'i18n:errors.conflict'),
    ).toBe('Conflicto con el recurso.');
    expect(
      i18n.translateErrorMessage(ERROR_CODES.CONFLICT, 'Custom domain message'),
    ).toBe('Custom domain message');
  });
});
