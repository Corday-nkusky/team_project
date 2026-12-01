package qa

import (
	"context"
	"errors"
	"github.com/Corday-nkusky/team_project/backend/internal/retrieval"
)

var ErrVectorUnavailable = errors.New("向量检索暂不可用")

// Search shares ranking and class isolation with Ask. Explicit vector modes require the dense path.
func (s *Service) Search(ctx context.Context, classID int64, question, mode string, materials []int64, strict bool) ([]Citation, VectorStatus, error) {
	if materials != nil && len(materials) == 0 {
		return []Citation{}, VectorSkipped, nil
	}
	idx, err := s.classIndex(ctx, classID)
	if err != nil {
		return nil, VectorSkipped, err
	}
	terms := retrieval.QueryTerms(question)
	if !strict && (idx.Len() == 0 || len(terms) == 0) {
		return []Citation{}, VectorSkipped, nil
	}
	cites, status := s.rankScope(ctx, idx, classID, question, terms, mode, materials)
	if strict && mode != "keyword" && (status == VectorUnavailable || status == VectorDisabled) {
		return nil, status, ErrVectorUnavailable
	}
	if cites == nil {
		cites = []Citation{}
	}
	return cites, status, nil
}
