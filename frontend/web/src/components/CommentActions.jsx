import React, { useState } from 'react';
import { useSelector } from 'react-redux';
import { postsApi } from '@instachat/shared';
import ReportModal from './ReportModal.jsx';

/**
 * "Delete" for the comment's author or the owner of the post/reel it's
 * on; "Report" for everyone else. onDeleted(deletedCount) runs after a
 * delete (the count includes the comment's replies).
 */
export default function CommentActions({ comment, ownerId, onDeleted }) {
  const myId = useSelector((state) => state.auth.user?._id);
  const [deleting, setDeleting] = useState(false);
  const [reporting, setReporting] = useState(false);

  const isAuthor = comment.user?._id === myId;
  const canDelete = isAuthor || (ownerId && ownerId === myId);

  const handleDelete = async () => {
    if (!window.confirm('Delete this comment?')) return;
    setDeleting(true);
    try {
      const res = await postsApi.deleteComment(comment._id);
      onDeleted?.(res?.data?.deleted || 1);
    } catch (err) {
      setDeleting(false);
      window.alert(err?.response?.data?.message || 'Failed to delete comment');
    }
  };

  return (
    <>
      {canDelete && (
        <button type="button" className="comment-reply-btn" onClick={handleDelete} disabled={deleting}>
          {deleting ? 'Deleting…' : 'Delete'}
        </button>
      )}
      {!isAuthor && (
        <button type="button" className="comment-reply-btn" onClick={() => setReporting(true)}>
          Report
        </button>
      )}
      {reporting && (
        <ReportModal targetType="comment" targetId={comment._id} onClose={() => setReporting(false)} />
      )}
    </>
  );
}
