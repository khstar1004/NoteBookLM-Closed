package backend

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/kataras/golog"
)

type AuthHandler struct {
	config Config
	store  *Store
}

func NewAuthHandler(cfg Config, store *Store) *AuthHandler {
	return &AuthHandler{
		config: cfg,
		store:  store,
	}
}

// HandleLocalLogin authenticates a local id/password login request.
func (h *AuthHandler) HandleLocalLogin(c *gin.Context) {
	var req struct {
		LoginID  string `json:"id" binding:"required"`
		Password string `json:"password" binding:"required"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "id and password are required"})
		return
	}

	req.LoginID = strings.TrimSpace(req.LoginID)
	user, err := h.store.AuthenticateLocalUser(context.Background(), req.LoginID, req.Password)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Invalid id or password"})
		return
	}

	h.handleSuccessfulLogin(
		c,
		user,
		"local",
		fmt.Sprintf(`{"provider":"local","id":"%s"}`, req.LoginID),
	)
}

func (h *AuthHandler) HandleMe(c *gin.Context) {
	userID := c.GetString("user_id")
	if userID == "" {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized"})
		return
	}

	user, err := h.store.GetUser(c, userID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "User not found"})
		return
	}

	c.JSON(http.StatusOK, h.userForClient(user))
}

// HandleTestLogin handles test mode login.
func (h *AuthHandler) HandleTestLogin(c *gin.Context) {
	if !h.config.EnableTestMode {
		c.JSON(http.StatusForbidden, gin.H{"error": "Test mode is not enabled"})
		return
	}

	ctx := context.Background()
	testUser := &User{
		ID:        h.config.TestUserID,
		Email:     h.config.TestUserEmail,
		Name:      h.config.TestUserName,
		AvatarURL: h.config.TestUserAvatar,
		Provider:  "test",
	}

	existingUser, err := h.store.GetUserByEmail(ctx, h.config.TestUserEmail)
	if err == nil && existingUser != nil {
		testUser = existingUser
	} else {
		if err := h.store.CreateUser(ctx, testUser); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to create test user"})
			return
		}
		testUser, err = h.store.GetUserByEmail(ctx, h.config.TestUserEmail)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to get test user"})
			return
		}
	}

	h.handleSuccessfulLogin(
		c,
		testUser,
		"test_mode",
		fmt.Sprintf(`{"provider":"test","email":"%s"}`, testUser.Email),
	)
}

// HandleTestMode returns whether test mode is enabled.
func (h *AuthHandler) HandleTestMode(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"enabled": h.config.EnableTestMode,
	})
}

func (h *AuthHandler) userForClient(user *User) *User {
	if user == nil {
		return nil
	}

	copyUser := *user
	if !h.config.EnableHashIDAPI {
		copyUser.HashID = ""
	}

	return &copyUser
}

func (h *AuthHandler) HandleLogout(c *gin.Context) {
	clearAuthCookie(c)
	clearLegacyAuthCookie(c)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (h *AuthHandler) handleSuccessfulLogin(c *gin.Context, user *User, resourceName, details string) {
	tokenString, err := GenerateJWT(user.ID, h.config.JWTSecret)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to generate token"})
		return
	}

	setAuthCookie(c, tokenString)
	clearLegacyAuthCookie(c)

	activityLog := &ActivityLog{
		UserID:       user.ID,
		Action:       "login",
		ResourceName: resourceName,
		Details:      details,
		IPAddress:    c.ClientIP(),
		UserAgent:    c.GetHeader("User-Agent"),
	}
	if err := h.store.LogActivity(context.Background(), activityLog); err != nil {
		golog.Errorf("failed to log login activity: %v", err)
	}

	c.JSON(http.StatusOK, gin.H{
		"token": tokenString,
		"user":  h.userForClient(user),
	})
}

func GenerateJWT(userID, secret string) (string, error) {
	claims := jwt.MapClaims{
		"user_id": userID,
		"exp":     time.Now().Add(time.Hour * 24 * 7).Unix(),
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	return token.SignedString([]byte(secret))
}
