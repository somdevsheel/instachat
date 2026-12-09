import React, { useRef, useState } from 'react';
import { useDispatch } from 'react-redux';
import { updateProfile } from '@instachat/shared';
import { uploadMediaFile } from '../utils/uploadMedia.js';
import Avatar from './Avatar.jsx';
import Modal from './Modal.jsx';

export default function EditProfileModal({ profile, onClose }) {
  const dispatch = useDispatch();
  const fileInputRef = useRef(null);

  const [username, setUsername] = useState(profile.username || '');
  const [bio, setBio] = useState(profile.bio || '');
  const [location, setLocation] = useState(profile.location || '');
  const [website, setWebsite] = useState(profile.website || '');
  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarPreview, setAvatarPreview] = useState(profile.profilePicture);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');

    try {
      let avatarKey;
      if (avatarFile) {
        const { key } = await uploadMediaFile(avatarFile);
        avatarKey = key;
      }

      const payload = {
        username: username.trim(),
        bio: bio.trim(),
        location: location.trim(),
        website: website.trim(),
      };
      if (avatarKey) payload.avatarKey = avatarKey;

      const result = await dispatch(updateProfile(payload));
      if (updateProfile.rejected.match(result)) {
        setError(result.payload || 'Failed to update profile');
        return;
      }

      onClose();
    } catch (err) {
      setError(err?.response?.data?.message || err.message || 'Failed to update profile');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal onClose={onClose} labelledBy="edit-profile-title">
      <h2 id="edit-profile-title" className="modal-title">
        Edit profile
      </h2>

      <form onSubmit={handleSave}>
        <div className="edit-avatar-row">
          <Avatar src={avatarPreview} username={username} size={64} />
          <button
            type="button"
            className="follow-button"
            onClick={() => fileInputRef.current?.click()}
          >
            Change photo
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={handleFileChange}
          />
        </div>

        <label className="form-label" htmlFor="edit-profile-username">Username</label>
        <input id="edit-profile-username"
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          className="form-input"
          maxLength={30}
        />

        <label className="form-label" htmlFor="edit-profile-bio">Bio</label>
        <textarea id="edit-profile-bio"
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          className="form-input"
          rows={3}
          maxLength={150}
        />

        <label className="form-label" htmlFor="edit-profile-location">Location</label>
        <input id="edit-profile-location"
          type="text"
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          className="form-input"
          placeholder="Where are you based?"
          maxLength={100}
        />

        <label className="form-label" htmlFor="edit-profile-website">Website</label>
        <input id="edit-profile-website"
          type="text"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
          className="form-input"
          placeholder="yourwebsite.com"
          maxLength={200}
        />

        {error && <div className="auth-error">{error}</div>}

        <div className="modal-actions">
          <button type="button" className="modal-cancel" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="follow-button" disabled={submitting}>
            {submitting ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
