const express = require('express');
const router = express.Router();
const listingController = require('../../controllers/listing.controller');
const { protect } = require('../../middlewares/auth.middleware');

router.get('/', protect, listingController.getListings);
router.post('/', protect, listingController.createListing);
router.get('/:listingId', protect, listingController.getListingById);
router.patch('/:listingId', protect, listingController.updateListing);
router.put('/:listingId/sold', protect, listingController.setSold);
router.delete('/:listingId', protect, listingController.deleteListing);
router.post('/:listingId/message', protect, listingController.messageSeller);

module.exports = router;
