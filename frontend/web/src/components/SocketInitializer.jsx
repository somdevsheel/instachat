import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { initSocket, disconnectSocket, refreshChat, chatRemoved } from '@instachat/shared';

export default function SocketInitializer() {
  const dispatch = useDispatch();
  const { isAuthenticated, user } = useSelector((state) => state.auth);

  useEffect(() => {
    if (!(isAuthenticated && user?._id)) {
      disconnectSocket();
      return () => disconnectSocket();
    }

    // Group changes (name, members, admins), wherever you are in the app.
    const onGroupUpdated = ({ chatId }) => dispatch(refreshChat(chatId));
    const onRemoved = ({ chatId }) => dispatch(chatRemoved(chatId));
    let bound = null;
    let cancelled = false;
    initSocket().then((socket) => {
      if (cancelled || !socket) return;
      bound = socket;
      socket.on('group_updated', onGroupUpdated);
      socket.on('removed_from_group', onRemoved);
    });

    return () => {
      cancelled = true;
      bound?.off('group_updated', onGroupUpdated);
      bound?.off('removed_from_group', onRemoved);
      disconnectSocket();
    };
  }, [dispatch, isAuthenticated, user?._id]);

  return null;
}
