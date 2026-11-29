import { useEffect, useRef, useState } from 'react';
import i18n from '../i18n';
import { ModalConfirmacion } from './ModalConfirmacion';

type Request = { message: string; allowCancel: boolean };

export function useLocalizedDialog() {
  const [request, setRequest] = useState<Request>();
  const resolve = useRef<((accepted: boolean) => void) | undefined>(undefined);

  useEffect(() => () => {
    resolve.current?.(false);
    resolve.current = undefined;
  }, []);

  function ask(message: string, allowCancel = true) {
    if (resolve.current) return Promise.resolve(false);
    return new Promise<boolean>(done => {
      resolve.current = done;
      setRequest({ message, allowCancel });
    });
  }

  function close(accepted: boolean) {
    const done = resolve.current;
    resolve.current = undefined;
    setRequest(undefined);
    done?.(accepted);
  }

  const dialog = request && (
    <ModalConfirmacion
      isOpen
      tipo={request.allowCancel ? 'warning' : 'info'}
      title={request.message}
      confirmText={i18n.t(request.allowCancel ? 'ui.dialog.confirm' : 'ui.dialog.close')}
      cancelText={request.allowCancel ? i18n.t('ui.dialog.cancel') : ''}
      onClose={() => close(false)}
      onConfirm={() => close(true)}
    />
  );

  return { ask, dialog };
}
