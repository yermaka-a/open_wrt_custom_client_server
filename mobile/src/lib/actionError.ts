import { ApiError } from '../api/client';

export function actionErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'unauthorized':
        return 'Неверный write-passkey. Проверьте его и сохраните снова.';
      case 'write_not_configured':
        return 'Write-контур на роутере не настроен: нет /etc/ucode-dashboard/write_token.';
      case 'telegram_failed':
        return 'Не удалось отправить код в Telegram. Действие не выполнено.';
      case 'action_failed':
        return 'Роутер не выполнил действие.';
      case 'action_disabled':
        return 'Действие отключено на роутере: безопасный helper ещё не установлен.';
      case 'invalid_code':
        return 'Неверный код. Проверьте цифры из сообщения Telegram.';
      case 'expired_or_missing':
        return 'Код истёк или запрос уже использован. Запросите новый.';
      case 'too_many_attempts':
        return 'Слишком много попыток. Запросите новый код.';
      case 'rate_limited':
        return 'Слишком часто. Подождите несколько секунд и повторите.';
      case 'invalid_target':
      case 'invalid_arg':
      case 'unknown_action':
      case 'invalid_request':
        return 'Недопустимые параметры действия.';
      default:
        break;
    }
    if (error.kind === 'network') return 'Нет соединения с роутером.';
    if (error.kind === 'timeout') return 'Роутер не ответил.';
  }
  return 'Не удалось выполнить действие.';
}
