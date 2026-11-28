
def count_words(text):
    text = text.lower()
    count = {}
    for word in text.split(" "):
        word = word.strip()
        if word in count:
            count[word] += 1
        else:
            count[word] = 1
    return count

def top_word(text):
    count = count_words(text)
    max = 0
    top_word = ""
    for entry in count:
        if count[entry] > max:
            max = count[entry]
            top_word= entry

    return top_word
    








print(count_words("The cat saw the dog. The dog ran!"))
# {'the': 3, 'cat': 1, 'saw': 1, 'dog': 2, 'ran': 1}
print(top_word("The cat saw the dog. The dog ran!"))   # the
print(top_word("b a b a"))                             # a
print(count_words("Hi!! hi, HI?"))                     # {'hi': 3}
print(count_words(""))                                 # {}