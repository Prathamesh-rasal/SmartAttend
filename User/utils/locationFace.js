const User = require("../models/user");
const Admin = require("../models/admin");

const checkLocation = async (latitude, longitude, id) => {
    console.log('current : ', latitude, longitude);
    try {
        const user = await User.findById(id);

        if (!user || !user.adminId) {
            console.log("User or adminId not found");
            return false;
        }

        const admin = await Admin.findById(user.adminId);

        if (!admin || !admin.campusLocation) {
            console.log("Admin or campus location not found");
            return false;
        }

        const lat = Number(latitude);
        const lng = Number(longitude);
        const campusLat = Number(admin.campusLocation.latitude);
        const campusLng = Number(admin.campusLocation.longitude);
        const radius = Number(admin.campusLocation.radius);
        console.log('set location : ', campusLat, campusLng);
        console.log('radius : ', radius);

        if (
            !Number.isFinite(lat) ||
            !Number.isFinite(lng) ||
            !Number.isFinite(campusLat) ||
            !Number.isFinite(campusLng) ||
            !Number.isFinite(radius) ||
            lat < -90 || lat > 90 ||
            lng < -180 || lng > 180 ||
            radius < 0
        ) {
            return false;
        }

        const toRadians = deg => deg * Math.PI / 180;
        const R = 6371000;

        const dLat = toRadians(campusLat - lat);
        const dLng = toRadians(campusLng - lng);

        const a =
            Math.sin(dLat / 2) ** 2 +
            Math.cos(toRadians(lat)) *
            Math.cos(toRadians(campusLat)) *
            Math.sin(dLng / 2) ** 2;

        const distance =
            R * 2 * Math.atan2(
                Math.sqrt(a),
                Math.sqrt(1 - a)
            );

        console.log("Distance from campus:", distance, "meters");

        return distance <= radius;

    } catch (err) {
        console.error("Location check error:", err);
        return false;
    }
};

const checkCampusLocation = async (latitude, longitude) => {
    console.log("Checking campus location for coordinates:", latitude, longitude);
    try {
        const lat = Number(latitude);
        const lng = Number(longitude);

        if (
            !Number.isFinite(lat) ||
            !Number.isFinite(lng) ||
            lat < -90 || lat > 90 ||
            lng < -180 || lng > 180
        ) {
            return {
                isValid: false,
                message: "Invalid GPS coordinates."
            };
        }

        const admins = await Admin.find({
            "campusLocation.latitude": { $exists: true, $ne: null },
            "campusLocation.longitude": { $exists: true, $ne: null }
        });

        if (!admins || admins.length === 0) {
            console.log("No admin campus location found in database.");
            return {
                isValid: false,
                message: "Campus location is not configured in Admin settings."
            };
        }

        const toRadians = deg => deg * Math.PI / 180;
        const R = 6371000;

        let closestDistance = Infinity;
        let allowedRadius = 100;

        for (const admin of admins) {
            const campusLat = Number(admin.campusLocation.latitude);
            const campusLng = Number(admin.campusLocation.longitude);
            const radius = Number(admin.campusLocation.radius) || 100;

            if (!Number.isFinite(campusLat) || !Number.isFinite(campusLng)) continue;

            const dLat = toRadians(campusLat - lat);
            const dLng = toRadians(campusLng - lng);

            const a =
                Math.sin(dLat / 2) ** 2 +
                Math.cos(toRadians(lat)) *
                Math.cos(toRadians(campusLat)) *
                Math.sin(dLng / 2) ** 2;

            const distance = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

            if (distance < closestDistance) {
                closestDistance = distance;
                allowedRadius = radius;
            }

            if (distance <= radius) {
                return {
                    isValid: true,
                    distance: Math.round(distance),
                    radius: radius,
                    adminId: admin._id,
                    message: "Location verified. You are within the permitted campus radius."
                };
            }
        }

        return {
            isValid: false,
            distance: Math.round(closestDistance),
            radius: allowedRadius,
            message: `You are outside the permitted campus radius. Current distance: ${Math.round(closestDistance)}m (Permitted radius: ${allowedRadius}m).`
        };

    } catch (err) {
        console.error("Campus location check error:", err);
        return {
            isValid: false,
            message: "Error verifying location on server."
        };
    }
};

const checkFace = async (face1, id) => {
    try {
        const user = await User.findById(id);

        if (!user || !user.face_features) {
            console.log("User or saved face features not found");
            return false;
        }

        if (typeof face1 === "string") {
            face1 = JSON.parse(face1);
        }

        const face2 = user.face_features;

        if (
            !Array.isArray(face1) ||
            !Array.isArray(face2) ||
            face1.length !== 128 ||
            face2.length !== 128 ||
            !face1.every(Number.isFinite) ||
            !face2.every(Number.isFinite)
        ) {
            console.log("Invalid face features");
            return false;
        }

        let sum = 0;

        for (let i = 0; i < 128; i++) {
            sum += (face1[i] - face2[i]) ** 2;
        }

        const distance = Math.sqrt(sum);

        console.log("Face distance:", distance);

        return distance < 0.6;

    } catch (err) {
        console.error("Face check error:", err);
        return false;
    }
};

const findMatchingUser = async (face1) => {
    try {
        if (!face1) {
            console.log("No face descriptor provided");
            return null;
        }

        if (typeof face1 === "string") {
            try {
                face1 = JSON.parse(face1);
            } catch (e) {
                console.log("Failed to parse face1 JSON");
                return null;
            }
        }

        if (
            !Array.isArray(face1) ||
            face1.length !== 128 ||
            !face1.every(Number.isFinite)
        ) {
            console.log("Invalid face descriptor format");
            return null;
        }

        const users = await User.find({ "face_features.127": { $exists: true } });

        if (!users || users.length === 0) {
            console.log("No registered users with face features in database");
            return null;
        }

        let bestUser = null;
        let minDistance = 0.6; // Euclidean distance threshold (< 0.6)

        for (const user of users) {
            const face2 = user.face_features;
            if (!face2 || !Array.isArray(face2) || face2.length !== 128) continue;

            let sum = 0;
            for (let i = 0; i < 128; i++) {
                sum += (face1[i] - face2[i]) ** 2;
            }
            const distance = Math.sqrt(sum);

            if (distance < minDistance) {
                minDistance = distance;
                bestUser = user;
            }
        }

        if (bestUser) {
            console.log(`Face matched: ${bestUser.username} with Euclidean distance: ${minDistance.toFixed(4)}`);
        } else {
            console.log("Face does not match any registered user within threshold (<0.6).");
        }

        return bestUser;
    } catch (err) {
        console.error("findMatchingUser error:", err);
        return null;
    }
};

module.exports = {
    checkLocation,
    checkCampusLocation,
    checkFace,
    findMatchingUser
};
