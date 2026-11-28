(function () {
    const video = document.getElementById("video");
    const statusText = document.getElementById("status");
    const placeholder = document.getElementById("placeholder");
    const placeholderText = document.getElementById("placeholderText");
    const faceGuide = document.getElementById("faceGuide");
    const controlButtons = document.getElementById("controlButtons");
    const retryLocationBtn = document.getElementById("retryLocationBtn");

    const attendanceActionCard = document.getElementById("attendanceActionCard");
    const identifiedName = document.getElementById("identifiedName");
    const identifiedDept = document.getElementById("identifiedDept");
    const attendancePromptText = document.getElementById("attendancePromptText");
    const checkInBtn = document.getElementById("checkInBtn");
    const checkOutBtn = document.getElementById("checkOutBtn");
    const viewHistoryBtn = document.getElementById("viewHistoryBtn");
    const scanAgainBtn = document.getElementById("scanAgainBtn");

    // Only run on markAttendance page
    if (!video || !statusText) {
        return;
    }

    const MODEL_URL = "/models";
    let cameraStream = null;
    let modelsLoaded = false;
    let isProcessing = false;
    let isCooldown = false;
    let isMatched = false;
    let detectionInterval = null;
    let currentLatitude = null;
    let currentLongitude = null;
    let matchedUser = null;
    let lastExtractedFeatures = null;

    function setStatus(message, type = "") {
        if (!statusText) return;
        statusText.textContent = message;
        statusText.className = "status";
        if (type) {
            statusText.classList.add(type);
        }
    }

    function showRetryButton(show = true) {
        if (controlButtons) {
            controlButtons.style.display = show ? "flex" : "none";
        }
    }

    // Step 1: Location Verification Before Camera Access
    function verifyLocationAndProceed() {
        showRetryButton(false);
        if (attendanceActionCard) attendanceActionCard.style.display = "none";
        isMatched = false;
        matchedUser = null;

        setStatus("Requesting current GPS location to verify campus access...", "");
        if (placeholderText) {
            placeholderText.textContent = "Verifying campus location...";
        }

        if (!navigator.geolocation) {
            setStatus("Geolocation is not supported by your browser.", "error");
            if (placeholderText) {
                placeholderText.textContent = "Geolocation not supported";
            }
            showRetryButton(true);
            return;
        }

        navigator.geolocation.getCurrentPosition(
            async function (position) {
                currentLatitude = position.coords.latitude;
                currentLongitude = position.coords.longitude;

                setStatus("Verifying location against campus boundary...", "");

                try {
                    const response = await fetch("/verify-location", {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json",
                            "Accept": "application/json"
                        },
                        body: JSON.stringify({
                            latitude: currentLatitude,
                            longitude: currentLongitude
                        })
                    });

                    const data = await response.json();

                    if (!data.success) {
                        setStatus(
                            data.message || "Location verification failed: You are outside the permitted campus radius.",
                            "error"
                        );
                        if (placeholderText) {
                            placeholderText.textContent = "Outside permitted campus area";
                        }
                        showRetryButton(true);
                        stopCamera();
                        return;
                    }

                    // Location is verified and user is inside campus!
                    setStatus("Location verified! Starting camera...", "success");
                    showRetryButton(false);

                    // Proceed to start camera and initialize face recognition
                    await startCameraAndRecognition();

                } catch (err) {
                    console.error("Location verification network error:", err);
                    setStatus("Unable to verify location with the server. Please check your network.", "error");
                    if (placeholderText) {
                        placeholderText.textContent = "Location verification failed";
                    }
                    showRetryButton(true);
                    stopCamera();
                }
            },
            function (error) {
                console.error("Geolocation error:", error);
                const messages = {
                    1: "Location permission denied. Please allow location access in your browser settings to proceed.",
                    2: "Location unavailable. Please ensure your device GPS/location service is enabled.",
                    3: "Location request timed out. Please try again."
                };

                const msg = messages[error.code] || "Unable to retrieve your current location.";
                setStatus(msg, "error");

                if (placeholderText) {
                    placeholderText.textContent = "Location access required";
                }
                showRetryButton(true);
                stopCamera();
            },
            {
                enableHighAccuracy: true,
                timeout: 15000,
                maximumAge: 0
            }
        );
    }

    // Step 2: Load Face Recognition Models
    async function loadFaceModels() {
        if (modelsLoaded) return true;
        try {
            await faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL);
            await faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL);
            await faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL);
            modelsLoaded = true;
            return true;
        } catch (error) {
            console.error("Face model load error:", error);
            setStatus("Failed to load face recognition models. Please check connection.", "error");
            return false;
        }
    }

    // Step 3: Start Webcam
    async function startCameraAndRecognition() {
        try {
            if (!navigator.mediaDevices?.getUserMedia) {
                throw new Error("Camera API is unavailable. Please use HTTPS or localhost.");
            }

            stopCamera();

            const stream = await navigator.mediaDevices.getUserMedia({
                video: {
                    facingMode: "user",
                    width: { ideal: 640 },
                    height: { ideal: 480 }
                },
                audio: false
            });

            cameraStream = stream;
            video.srcObject = stream;
            await video.play();

            video.classList.add("active");
            if (placeholder) placeholder.hidden = true;
            if (faceGuide) faceGuide.classList.add("visible");

            setStatus("Loading face recognition models...", "");
            const loaded = await loadFaceModels();
            if (!loaded) return;

            setStatus("Camera active. Looking for face... Please look directly into the camera.", "success");

            // Start continuous automatic face recognition
            startFaceRecognitionLoop();

        } catch (error) {
            console.error("Camera startup error:", error);
            stopCamera();

            const errorMsg =
                error.name === "NotAllowedError"
                    ? "Camera permission denied. Please allow camera access in your browser."
                    : error.name === "NotFoundError"
                    ? "No camera found on this device."
                    : error.message || "Unable to start camera.";

            setStatus(errorMsg, "error");
            if (placeholderText) {
                placeholderText.textContent = "Camera access error";
            }
            showRetryButton(true);
        }
    }

    // Step 4: Continuous Real-Time Face Recognition Loop
    function startFaceRecognitionLoop() {
        if (detectionInterval) {
            clearInterval(detectionInterval);
        }

        detectionInterval = setInterval(async () => {
            if (isProcessing || isCooldown || isMatched || !cameraStream || !video.videoWidth || !modelsLoaded) {
                return;
            }

            try {
                const detection = await faceapi
                    .detectSingleFace(
                        video,
                        new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 })
                    )
                    .withFaceLandmarks()
                    .withFaceDescriptor();

                if (!detection) {
                    return;
                }

                // Face detected! Prevent overlapping detection requests
                isProcessing = true;
                setStatus("Face detected. Matching user with database...", "");

                const descriptor = Array.from(detection.descriptor);
                lastExtractedFeatures = descriptor;

                const response = await fetch("/api/recognize-user", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "Accept": "application/json"
                    },
                    body: JSON.stringify({
                        face_features: descriptor,
                        latitude: currentLatitude,
                        longitude: currentLongitude
                    })
                });

                const result = await response.json();

                if (result.notRecognized) {
                    // Face not recognized among registered users
                    setStatus("User Not Recognized. Please make sure you are registered.", "error");
                    isCooldown = true;
                    setTimeout(() => {
                        isCooldown = false;
                        isProcessing = false;
                        if (!isMatched) {
                            setStatus("Looking for face... Please look into the camera.");
                        }
                    }, 2500);
                    return;
                }

                if (result.locationError) {
                    setStatus(result.message || "Location verification failed.", "error");
                    isProcessing = false;
                    return;
                }

                if (result.success && result.matched) {
                    // Successful face match!
                    isMatched = true;
                    matchedUser = result.user;
                    const att = result.attendanceStatus;

                    // Stop continuous scanning
                    if (faceGuide) faceGuide.classList.remove("visible");
                    setStatus("Face recognized successfully!", "success");

                    // Show attendance action card
                    if (attendanceActionCard) {
                        attendanceActionCard.style.display = "block";
                        if (identifiedName) identifiedName.textContent = "Welcome, " + result.user.username + "!";
                        if (identifiedDept) identifiedDept.textContent = result.user.department ? "Department: " + result.user.department : "";

                        // Condition A: Check-In
                        if (att.canCheckIn) {
                            if (attendancePromptText) {
                                attendancePromptText.textContent = "Ready for Check-In. Click Check-In below to record your arrival.";
                            }
                            if (checkInBtn) checkInBtn.style.display = "inline-flex";
                            if (checkOutBtn) checkOutBtn.style.display = "none";
                            if (viewHistoryBtn) viewHistoryBtn.style.display = "none";
                        }
                        // Condition B: Check-Out
                        else if (att.canCheckOut) {
                            const checkInFormatted = att.checkInTime || "--";
                            if (attendancePromptText) {
                                attendancePromptText.textContent = `Checked-in today at ${checkInFormatted}. Click Check-Out below to record exit.`;
                            }
                            if (checkInBtn) checkInBtn.style.display = "none";
                            if (checkOutBtn) checkOutBtn.style.display = "inline-flex";
                            if (viewHistoryBtn) viewHistoryBtn.style.display = "none";
                        }
                        // Condition C: Already Completed
                        else if (att.alreadyCompleted) {
                            if (attendancePromptText) {
                                attendancePromptText.textContent = "Today's attendance is already completed.";
                            }
                            if (checkInBtn) checkInBtn.style.display = "none";
                            if (checkOutBtn) checkOutBtn.style.display = "none";
                            if (viewHistoryBtn) viewHistoryBtn.style.display = "inline-flex";
                            setStatus("Today's attendance is already completed.", "success");
                        }
                    }
                    return;
                }

                // Fallback error
                setStatus(result.message || "Face matching error.", "error");
                isCooldown = true;
                setTimeout(() => {
                    isCooldown = false;
                    isProcessing = false;
                }, 2000);

            } catch (err) {
                console.error("Face recognition tick error:", err);
                isProcessing = false;
            }
        }, 750);
    }

    // Submit Attendance (Check-In or Check-Out)
    async function submitAttendance(action) {
        if (!matchedUser) {
            setStatus("No user matched. Please scan face again.", "error");
            return;
        }

        const activeBtn = action === "check-in" ? checkInBtn : checkOutBtn;
        if (activeBtn) {
            activeBtn.disabled = true;
            activeBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Recording...';
        }

        try {
            setStatus(`Recording ${action}...`, "");

            const response = await fetch("/recordAttendance", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Accept": "application/json"
                },
                body: JSON.stringify({
                    userId: matchedUser._id,
                    action: action,
                    latitude: currentLatitude,
                    longitude: currentLongitude,
                    face_features: lastExtractedFeatures
                })
            });

            const result = await response.json();

            if (result.success && result.redirectUrl) {
                window.location.href = result.redirectUrl;
                return;
            }

            setStatus(result.message || "Failed to record attendance.", "error");
            if (activeBtn) {
                activeBtn.disabled = false;
                activeBtn.innerHTML = action === "check-in"
                    ? '<i class="bi bi-box-arrow-in-right me-1"></i> Check-In'
                    : '<i class="bi bi-box-arrow-right me-1"></i> Check-Out';
            }

        } catch (err) {
            console.error("Attendance submission error:", err);
            setStatus("Network error while recording attendance.", "error");
            if (activeBtn) {
                activeBtn.disabled = false;
                activeBtn.innerHTML = action === "check-in"
                    ? '<i class="bi bi-box-arrow-in-right me-1"></i> Check-In'
                    : '<i class="bi bi-box-arrow-right me-1"></i> Check-Out';
            }
        }
    }

    function stopCamera() {
        if (detectionInterval) {
            clearInterval(detectionInterval);
            detectionInterval = null;
        }

        if (cameraStream) {
            cameraStream.getTracks().forEach(track => track.stop());
            cameraStream = null;
        }

        if (video) {
            video.pause();
            video.srcObject = null;
            video.classList.remove("active");
        }

        if (placeholder) placeholder.hidden = false;
        if (faceGuide) faceGuide.classList.remove("visible");

        isProcessing = false;
        isCooldown = false;
    }

    // Event Listeners
    if (retryLocationBtn) {
        retryLocationBtn.addEventListener("click", () => {
            verifyLocationAndProceed();
        });
    }

    if (checkInBtn) {
        checkInBtn.addEventListener("click", () => {
            submitAttendance("check-in");
        });
    }

    if (checkOutBtn) {
        checkOutBtn.addEventListener("click", () => {
            submitAttendance("check-out");
        });
    }

    if (scanAgainBtn) {
        scanAgainBtn.addEventListener("click", () => {
            if (attendanceActionCard) attendanceActionCard.style.display = "none";
            if (checkInBtn) checkInBtn.style.display = "none";
            if (checkOutBtn) checkOutBtn.style.display = "none";
            if (viewHistoryBtn) viewHistoryBtn.style.display = "none";
            isMatched = false;
            isProcessing = false;
            isCooldown = false;
            matchedUser = null;
            if (faceGuide) faceGuide.classList.add("visible");
            setStatus("Camera active. Looking for face... Please look directly into the camera.", "success");
        });
    }

    window.addEventListener("beforeunload", () => {
        stopCamera();
    });

    // Automatically trigger location verification on page load
    verifyLocationAndProceed();
})();
