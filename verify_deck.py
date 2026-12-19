from pptx import Presentation
p = Presentation('Surakshit_Bharat_SakshyaTrace_Proposal.pptx')
slide = p.slides[1]
shapes = [s for s in slide.shapes if s.has_text_frame]
for s in shapes:
    print(s.text_frame.text[:200])