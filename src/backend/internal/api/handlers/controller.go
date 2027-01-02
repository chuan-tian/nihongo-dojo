package controller

import (
	"context"
	"errors"
	"net/http"
	"time"

	"nihongo-dojo/internal/api/openapi/generated"
	"nihongo-dojo/internal/models"
	"nihongo-dojo/internal/services"
)

const errBodyRequired = "request body is required"

type Controller interface {
	generated.StrictServerInterface
}

type controller struct {
	svc services.Service
}

// NewController constructs a Controller implementing generated.StrictServerInterface.
func NewController(svc services.Service) Controller {
	return &controller{svc: svc}
}

func (c *controller) GetHealth(ctx context.Context, _ generated.GetHealthRequestObject) (generated.GetHealthResponseObject, error) {
	return generated.GetHealth200JSONResponse(c.svc.GetHealth(ctx)), nil
}

func (c *controller) GetAuthStatus(ctx context.Context, _ generated.GetAuthStatusRequestObject) (generated.GetAuthStatusResponseObject, error) {
	return generated.GetAuthStatus200JSONResponse(c.svc.GetAuthStatus(ctx)), nil
}

func (c *controller) RegisterUser(ctx context.Context, request generated.RegisterUserRequestObject) (generated.RegisterUserResponseObject, error) {
	if request.Body == nil {
		return generated.RegisterUser400JSONResponse(missingBodyErrorResponse()), nil
	}
	user, svcErr := c.svc.RegisterUser(ctx, *request.Body)
	if svcErr != nil {
		errResp := createErrorResponse(svcErr)
		switch svcErr.Code {
		case models.ErrorCodeBadUserInput:
			return generated.RegisterUser400JSONResponse(errResp), nil
		case models.ErrorCodeConflict:
			return generated.RegisterUser409JSONResponse(errResp), nil
		case models.ErrorCodeRateLimited:
			return generated.RegisterUser429JSONResponse(errResp), nil
		default:
			return generated.RegisterUser500JSONResponse(errResp), nil
		}
	}
	return generated.RegisterUser200JSONResponse(user), nil
}

func (c *controller) LoginUser(ctx context.Context, request generated.LoginUserRequestObject) (generated.LoginUserResponseObject, error) {
	if request.Body == nil {
		return generated.LoginUser400JSONResponse(missingBodyErrorResponse()), nil
	}
	user, svcErr := c.svc.LoginUser(ctx, *request.Body)
	if svcErr != nil {
		errResp := createErrorResponse(svcErr)
		switch svcErr.Code {
		case models.ErrorCodeBadUserInput:
			return generated.LoginUser400JSONResponse(errResp), nil
		case models.ErrorCodeUnauthorized:
			return generated.LoginUser401JSONResponse(errResp), nil
		case models.ErrorCodeRateLimited:
			return generated.LoginUser429JSONResponse(errResp), nil
		default:
			return generated.LoginUser500JSONResponse(errResp), nil
		}
	}
	return generated.LoginUser200JSONResponse(user), nil
}

func (c *controller) ChangePassword(ctx context.Context, request generated.ChangePasswordRequestObject) (generated.ChangePasswordResponseObject, error) {
	if request.Body == nil {
		return generated.ChangePassword400JSONResponse(missingBodyErrorResponse()), nil
	}
	res, svcErr := c.svc.ChangePassword(ctx, *request.Body)
	if svcErr != nil {
		errResp := createErrorResponse(svcErr)
		switch svcErr.Code {
		case models.ErrorCodeBadUserInput:
			return generated.ChangePassword400JSONResponse(errResp), nil
		case models.ErrorCodeUnauthorized:
			return generated.ChangePassword401JSONResponse(errResp), nil
		case models.ErrorCodeForbidden:
			return generated.ChangePassword403JSONResponse(errResp), nil
		default:
			return generated.ChangePassword500JSONResponse(errResp), nil
		}
	}
	return generated.ChangePassword200JSONResponse(res), nil
}

func (c *controller) LogoutSession(ctx context.Context, _ generated.LogoutSessionRequestObject) (generated.LogoutSessionResponseObject, error) {
	return generated.LogoutSession200JSONResponse(c.svc.LogoutSession(ctx)), nil
}

func (c *controller) ListMistakes(ctx context.Context, _ generated.ListMistakesRequestObject) (generated.ListMistakesResponseObject, error) {
	return generated.ListMistakes200JSONResponse(c.svc.ListMistakes(ctx)), nil
}

func (c *controller) ListProgress(ctx context.Context, request generated.ListProgressRequestObject) (generated.ListProgressResponseObject, error) {
	items, svcErr := c.svc.ListProgress(ctx, request.Params.Type)
	if svcErr != nil {
		errResp := createErrorResponse(svcErr)
		if svcErr.Code == models.ErrorCodeUnauthorized {
			return generated.ListProgress401JSONResponse(errResp), nil
		}
		return generated.ListProgress500JSONResponse(errResp), nil
	}
	return generated.ListProgress200JSONResponse(items), nil
}

func (c *controller) RecordProgress(ctx context.Context, request generated.RecordProgressRequestObject) (generated.RecordProgressResponseObject, error) {
	if request.Body == nil {
		return generated.RecordProgress400JSONResponse(missingBodyErrorResponse()), nil
	}
	item, svcErr := c.svc.RecordProgress(ctx, *request.Body)
	if svcErr != nil {
		errResp := createErrorResponse(svcErr)
		switch svcErr.Code {
		case models.ErrorCodeBadUserInput:
			return generated.RecordProgress400JSONResponse(errResp), nil
		case models.ErrorCodeUnauthorized:
			return generated.RecordProgress401JSONResponse(errResp), nil
		default:
			return generated.RecordProgress500JSONResponse(errResp), nil
		}
	}
	return generated.RecordProgress200JSONResponse(item), nil
}

func (c *controller) MergeGuestProgress(ctx context.Context, request generated.MergeGuestProgressRequestObject) (generated.MergeGuestProgressResponseObject, error) {
	if request.Body == nil {
		return generated.MergeGuestProgress400JSONResponse(missingBodyErrorResponse()), nil
	}
	res, svcErr := c.svc.MergeGuestProgress(ctx, *request.Body)
	if svcErr != nil {
		errResp := createErrorResponse(svcErr)
		switch svcErr.Code {
		case models.ErrorCodeBadUserInput:
			return generated.MergeGuestProgress400JSONResponse(errResp), nil
		case models.ErrorCodeUnauthorized:
			return generated.MergeGuestProgress401JSONResponse(errResp), nil
		default:
			return generated.MergeGuestProgress500JSONResponse(errResp), nil
		}
	}
	return generated.MergeGuestProgress200JSONResponse(res), nil
}

func (c *controller) ListFocusTopics(ctx context.Context, _ generated.ListFocusTopicsRequestObject) (generated.ListFocusTopicsResponseObject, error) {
	topics, svcErr := c.svc.ListFocusTopics(ctx)
	if svcErr != nil {
		errResp := createErrorResponse(svcErr)
		if svcErr.Code == models.ErrorCodeUnauthorized {
			return generated.ListFocusTopics401JSONResponse(errResp), nil
		}
		return generated.ListFocusTopics500JSONResponse(errResp), nil
	}
	return generated.ListFocusTopics200JSONResponse(topics), nil
}

func (c *controller) UpsertFocusTopic(ctx context.Context, request generated.UpsertFocusTopicRequestObject) (generated.UpsertFocusTopicResponseObject, error) {
	if request.Body == nil {
		return generated.UpsertFocusTopic400JSONResponse(missingBodyErrorResponse()), nil
	}
	topic, svcErr := c.svc.UpsertFocusTopic(ctx, *request.Body)
	if svcErr != nil {
		errResp := createErrorResponse(svcErr)
		switch svcErr.Code {
		case models.ErrorCodeBadUserInput:
			return generated.UpsertFocusTopic400JSONResponse(errResp), nil
		case models.ErrorCodeUnauthorized:
			return generated.UpsertFocusTopic401JSONResponse(errResp), nil
		default:
			return generated.UpsertFocusTopic500JSONResponse(errResp), nil
		}
	}
	return generated.UpsertFocusTopic200JSONResponse(topic), nil
}

func (c *controller) PinFocusTopic(ctx context.Context, request generated.PinFocusTopicRequestObject) (generated.PinFocusTopicResponseObject, error) {
	if request.Body == nil {
		return generated.PinFocusTopic400JSONResponse(missingBodyErrorResponse()), nil
	}
	topics, svcErr := c.svc.PinFocusTopic(ctx, *request.Body)
	if svcErr != nil {
		errResp := createErrorResponse(svcErr)
		switch svcErr.Code {
		case models.ErrorCodeBadUserInput:
			return generated.PinFocusTopic400JSONResponse(errResp), nil
		case models.ErrorCodeUnauthorized:
			return generated.PinFocusTopic401JSONResponse(errResp), nil
		default:
			return generated.PinFocusTopic500JSONResponse(errResp), nil
		}
	}
	return generated.PinFocusTopic200JSONResponse(topics), nil
}

func (c *controller) ListCustomItems(ctx context.Context, _ generated.ListCustomItemsRequestObject) (generated.ListCustomItemsResponseObject, error) {
	items, svcErr := c.svc.ListCustomItems(ctx)
	if svcErr != nil {
		errResp := createErrorResponse(svcErr)
		if svcErr.Code == models.ErrorCodeUnauthorized {
			return generated.ListCustomItems401JSONResponse(errResp), nil
		}
		return generated.ListCustomItems500JSONResponse(errResp), nil
	}
	return generated.ListCustomItems200JSONResponse(items), nil
}

func (c *controller) UpsertCustomItem(ctx context.Context, request generated.UpsertCustomItemRequestObject) (generated.UpsertCustomItemResponseObject, error) {
	if request.Body == nil {
		return generated.UpsertCustomItem400JSONResponse(missingBodyErrorResponse()), nil
	}
	item, svcErr := c.svc.UpsertCustomItem(ctx, *request.Body)
	if svcErr != nil {
		errResp := createErrorResponse(svcErr)
		switch svcErr.Code {
		case models.ErrorCodeBadUserInput:
			return generated.UpsertCustomItem400JSONResponse(errResp), nil
		case models.ErrorCodeUnauthorized:
			return generated.UpsertCustomItem401JSONResponse(errResp), nil
		default:
			return generated.UpsertCustomItem500JSONResponse(errResp), nil
		}
	}
	return generated.UpsertCustomItem200JSONResponse(item), nil
}

func (c *controller) DeleteCustomItem(ctx context.Context, request generated.DeleteCustomItemRequestObject) (generated.DeleteCustomItemResponseObject, error) {
	if svcErr := c.svc.DeleteCustomItem(ctx, request.Id); svcErr != nil {
		errResp := createErrorResponse(svcErr)
		if svcErr.Code == models.ErrorCodeUnauthorized {
			return generated.DeleteCustomItem401JSONResponse(errResp), nil
		}
		return generated.DeleteCustomItem500JSONResponse(errResp), nil
	}
	return generated.DeleteCustomItem200JSONResponse{Deleted: true}, nil
}

func (c *controller) ListTranslations(ctx context.Context, _ generated.ListTranslationsRequestObject) (generated.ListTranslationsResponseObject, error) {
	ovs, svcErr := c.svc.ListTranslations(ctx)
	if svcErr != nil {
		errResp := createErrorResponse(svcErr)
		if svcErr.Code == models.ErrorCodeUnauthorized {
			return generated.ListTranslations401JSONResponse(errResp), nil
		}
		return generated.ListTranslations500JSONResponse(errResp), nil
	}
	return generated.ListTranslations200JSONResponse(ovs), nil
}

func (c *controller) UpsertTranslation(ctx context.Context, request generated.UpsertTranslationRequestObject) (generated.UpsertTranslationResponseObject, error) {
	if request.Body == nil {
		return generated.UpsertTranslation400JSONResponse(missingBodyErrorResponse()), nil
	}
	ov, svcErr := c.svc.UpsertTranslation(ctx, *request.Body)
	if svcErr != nil {
		errResp := createErrorResponse(svcErr)
		switch svcErr.Code {
		case models.ErrorCodeBadUserInput:
			return generated.UpsertTranslation400JSONResponse(errResp), nil
		case models.ErrorCodeUnauthorized:
			return generated.UpsertTranslation401JSONResponse(errResp), nil
		default:
			return generated.UpsertTranslation500JSONResponse(errResp), nil
		}
	}
	return generated.UpsertTranslation200JSONResponse(ov), nil
}

func (c *controller) GetPrefs(ctx context.Context, _ generated.GetPrefsRequestObject) (generated.GetPrefsResponseObject, error) {
	prefs, svcErr := c.svc.GetPrefs(ctx)
	if svcErr != nil {
		errResp := createErrorResponse(svcErr)
		if svcErr.Code == models.ErrorCodeUnauthorized {
			return generated.GetPrefs401JSONResponse(errResp), nil
		}
		return generated.GetPrefs500JSONResponse(errResp), nil
	}
	return generated.GetPrefs200JSONResponse(prefs), nil
}

func (c *controller) SetPrefs(ctx context.Context, request generated.SetPrefsRequestObject) (generated.SetPrefsResponseObject, error) {
	if request.Body == nil {
		return generated.SetPrefs400JSONResponse(missingBodyErrorResponse()), nil
	}
	prefs, svcErr := c.svc.SetPrefs(ctx, *request.Body)
	if svcErr != nil {
		errResp := createErrorResponse(svcErr)
		switch svcErr.Code {
		case models.ErrorCodeBadUserInput:
			return generated.SetPrefs400JSONResponse(errResp), nil
		case models.ErrorCodeUnauthorized:
			return generated.SetPrefs401JSONResponse(errResp), nil
		default:
			return generated.SetPrefs500JSONResponse(errResp), nil
		}
	}
	return generated.SetPrefs200JSONResponse(prefs), nil
}

func (c *controller) AskSenseiChat(ctx context.Context, request generated.AskSenseiChatRequestObject) (generated.AskSenseiChatResponseObject, error) {
	if request.Body == nil {
		return generated.AskSenseiChat400JSONResponse(missingBodyErrorResponse()), nil
	}
	res, svcErr := c.svc.AskSenseiChat(ctx, *request.Body)
	if svcErr != nil {
		return generated.AskSenseiChat400JSONResponse(createErrorResponse(svcErr)), nil
	}
	return generated.AskSenseiChat200JSONResponse(res), nil
}

func missingBodyErrorResponse() generated.ErrorResponse {
	return createErrorResponse(models.NewServiceError(models.ErrorCodeBadUserInput, errors.New(errBodyRequired)))
}

func createErrorResponse(svcErr *models.ServiceError) generated.ErrorResponse {
	httpCode := http.StatusInternalServerError
	switch svcErr.Code {
	case models.ErrorCodeBadUserInput:
		httpCode = http.StatusBadRequest
	case models.ErrorCodeUnauthorized:
		httpCode = http.StatusUnauthorized
	case models.ErrorCodeForbidden:
		httpCode = http.StatusForbidden
	case models.ErrorCodeNotFound:
		httpCode = http.StatusNotFound
	case models.ErrorCodeConflict:
		httpCode = http.StatusConflict
	case models.ErrorCodeRateLimited:
		httpCode = http.StatusTooManyRequests
	}

	return generated.ErrorResponse{
		HttpStatusCode: generated.HTTPStatusEnum(httpCode),
		Messages: []generated.ErrorMessage{
			{
				Code:      string(svcErr.Code),
				Message:   svcErr.Err.Error(),
				Timestamp: time.Now().UTC(),
			},
		},
	}
}
